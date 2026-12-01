-- Месячный учёт ГСМ и показаний спидометра + цепной пересчёт выездов.
CREATE TABLE IF NOT EXISTS vehicle_monthly_balances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    month_start DATE NOT NULL CHECK (EXTRACT(DAY FROM month_start) = 1),
    opening_fuel NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (opening_fuel >= 0),
    opening_odometer NUMERIC(12,1) NOT NULL DEFAULT 0 CHECK (opening_odometer >= 0),
    opening_fuel_manual BOOLEAN NOT NULL DEFAULT FALSE,
    opening_odometer_manual BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT,
    created_by UUID REFERENCES auth.users(id),
    updated_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(vehicle_id, month_start)
);
ALTER TABLE vehicle_monthly_balances ADD COLUMN IF NOT EXISTS opening_fuel_manual BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE vehicle_monthly_balances ADD COLUMN IF NOT EXISTS opening_odometer_manual BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_vehicle_monthly_balances_month
    ON vehicle_monthly_balances(month_start, vehicle_id);

-- Начальник УПО имеет доступ ко всем подразделениям, как предусмотрено ролевой моделью проекта.
CREATE OR REPLACE FUNCTION can_access_unit(p_unit_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT is_admin()
        OR EXISTS (SELECT 1 FROM users_profiles p WHERE p.id = auth.uid() AND p.is_active AND p.role = 'upo_chief')
        OR auth_user_unit_id() = p_unit_id;
$$;
ALTER TABLE vehicle_monthly_balances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS vehicle_monthly_balances_select ON vehicle_monthly_balances;
CREATE POLICY vehicle_monthly_balances_select ON vehicle_monthly_balances FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM vehicles v WHERE v.id = vehicle_monthly_balances.vehicle_id AND can_access_unit(v.unit_id)));
DROP POLICY IF EXISTS vehicle_monthly_balances_insert ON vehicle_monthly_balances;
CREATE POLICY vehicle_monthly_balances_insert ON vehicle_monthly_balances FOR INSERT TO authenticated
WITH CHECK (auth_user_role() IN ('admin', 'upo_chief', 'chief', 'deputy') AND EXISTS (SELECT 1 FROM vehicles v WHERE v.id = vehicle_monthly_balances.vehicle_id AND can_access_unit(v.unit_id)));
DROP POLICY IF EXISTS vehicle_monthly_balances_update ON vehicle_monthly_balances;
CREATE POLICY vehicle_monthly_balances_update ON vehicle_monthly_balances FOR UPDATE TO authenticated
USING (auth_user_role() IN ('admin', 'upo_chief', 'chief', 'deputy') AND EXISTS (SELECT 1 FROM vehicles v WHERE v.id = vehicle_monthly_balances.vehicle_id AND can_access_unit(v.unit_id)))
WITH CHECK (auth_user_role() IN ('admin', 'upo_chief', 'chief', 'deputy') AND EXISTS (SELECT 1 FROM vehicles v WHERE v.id = vehicle_monthly_balances.vehicle_id AND can_access_unit(v.unit_id)));
GRANT SELECT, INSERT, UPDATE ON vehicle_monthly_balances TO authenticated;

CREATE OR REPLACE FUNCTION validate_vehicle_monthly_balance()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE v_capacity NUMERIC;
BEGIN
    SELECT tank_capacity INTO v_capacity FROM vehicles WHERE id = NEW.vehicle_id;
    IF v_capacity IS NOT NULL AND NEW.opening_fuel > v_capacity THEN
        RAISE EXCEPTION 'Начальный остаток топлива (%.2f л) превышает ёмкость бака (%.2f л)', NEW.opening_fuel, v_capacity;
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS vehicle_monthly_balance_validate ON vehicle_monthly_balances;
CREATE TRIGGER vehicle_monthly_balance_validate BEFORE INSERT OR UPDATE ON vehicle_monthly_balances
FOR EACH ROW EXECUTE FUNCTION validate_vehicle_monthly_balance();

-- В пределах месяца используем последний выезд; если его нет — месячный остаток,
-- затем последний выезд предыдущих месяцев и только потом initial_fuel машины.
CREATE OR REPLACE FUNCTION get_previous_fuel_left(p_vehicle_id UUID, p_trip_date DATE, p_exclude_trip_id UUID DEFAULT NULL)
RETURNS NUMERIC LANGUAGE plpgsql STABLE AS $$
DECLARE v_prev NUMERIC; v_opening NUMERIC; v_month DATE := date_trunc('month', p_trip_date)::date; v_initial NUMERIC;
BEGIN
    SELECT t.fuel_left INTO v_prev FROM trips t
    WHERE t.vehicle_id = p_vehicle_id AND t.trip_date >= v_month
      AND (t.trip_date < p_trip_date OR (t.trip_date = p_trip_date AND (p_exclude_trip_id IS NULL OR (t.created_at, t.id) < (SELECT x.created_at, x.id FROM trips x WHERE x.id = p_exclude_trip_id))))
      AND (p_exclude_trip_id IS NULL OR t.id <> p_exclude_trip_id)
    ORDER BY t.trip_date DESC, t.created_at DESC, t.id DESC LIMIT 1;
    IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;

    SELECT opening_fuel INTO v_opening FROM vehicle_monthly_balances
    WHERE vehicle_id = p_vehicle_id AND month_start = v_month;
    IF v_opening IS NOT NULL THEN RETURN v_opening; END IF;

    SELECT t.fuel_left INTO v_prev FROM trips t
    WHERE t.vehicle_id = p_vehicle_id AND t.trip_date < v_month
      AND (p_exclude_trip_id IS NULL OR t.id <> p_exclude_trip_id)
    ORDER BY t.trip_date DESC, t.created_at DESC, t.id DESC LIMIT 1;
    IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;

    SELECT initial_fuel INTO v_initial FROM vehicles WHERE id = p_vehicle_id;
    RETURN COALESCE(v_initial, 0);
END; $$;
GRANT EXECUTE ON FUNCTION get_previous_fuel_left(UUID, DATE, UUID) TO authenticated;

-- Важное исправление: вызываем актуальную сигнатуру расчёта с city_km и highway_km.
CREATE OR REPLACE FUNCTION trg_trips_calculate_fuel()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE v_calc RECORD; v_prev NUMERIC; v_calc_left NUMERIC; v_capacity NUMERIC;
BEGIN
    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NOT NEW.fuel_used_manual) THEN
        SELECT * INTO v_calc FROM calculate_fuel_used(NEW.vehicle_id, NEW.trip_date, NEW.city_km, NEW.highway_km,
            NEW.pump_min, NEW.no_pump_min, NEW.shift_duty_min, NEW.season_override);
        NEW.fuel_used := v_calc.fuel_used; NEW.applied_order_id := v_calc.order_id; NEW.applied_season := v_calc.season;
        NEW.fuel_used_manual := FALSE; NEW.fuel_used_reason := NULL;
    ELSIF TG_OP = 'UPDATE' AND NEW.fuel_used_manual THEN
        IF NEW.fuel_used_reason IS NULL OR TRIM(NEW.fuel_used_reason) = '' THEN
            RAISE EXCEPTION 'При ручной корректировке расхода топлива обязательно указать причину';
        END IF;
        SELECT order_id, season INTO NEW.applied_order_id, NEW.applied_season
        FROM calculate_fuel_used(NEW.vehicle_id, NEW.trip_date, NEW.city_km, NEW.highway_km,
            NEW.pump_min, NEW.no_pump_min, NEW.shift_duty_min, NEW.season_override);
    END IF;

    IF NEW.fuel_start_manual THEN
        IF NEW.fuel_start IS NULL THEN RAISE EXCEPTION 'Укажите остаток топлива на начало'; END IF;
        v_prev := NEW.fuel_start;
    ELSE
        v_prev := get_previous_fuel_left(NEW.vehicle_id, NEW.trip_date, CASE WHEN TG_OP = 'UPDATE' THEN NEW.id ELSE NULL END);
    END IF;
    NEW.fuel_start := ROUND(v_prev, 2);
    IF NEW.odometer_start IS NOT NULL AND NEW.odometer < NEW.odometer_start THEN
        RAISE EXCEPTION 'Показания спидометра на конец (%) меньше, чем на начало (%)', NEW.odometer, NEW.odometer_start;
    END IF;
    v_calc_left := ROUND(v_prev + COALESCE(NEW.fuel_filled, 0) - COALESCE(NEW.fuel_used, 0), 2);
    NEW.fuel_left_calculated := v_calc_left;
    IF NEW.fuel_left_manual THEN
        IF NEW.fuel_left IS NULL THEN RAISE EXCEPTION 'Укажите остаток в баке'; END IF;
        NEW.fuel_left := ROUND(NEW.fuel_left, 2);
    ELSE NEW.fuel_left := v_calc_left;
    END IF;
    SELECT tank_capacity INTO v_capacity FROM vehicles WHERE id = NEW.vehicle_id;
    IF NEW.fuel_left < 0 THEN RAISE EXCEPTION 'Остаток топлива не может быть отрицательным (получено: %)', NEW.fuel_left; END IF;
    IF v_capacity IS NOT NULL AND NEW.fuel_left > v_capacity THEN
        RAISE EXCEPTION 'Остаток топлива (% л) превышает ёмкость бака (% л)', NEW.fuel_left, v_capacity;
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END; $$;

-- Пересчёт всей цепочки после изменения/добавления/удаления выезда.
CREATE OR REPLACE FUNCTION recalculate_vehicle_trips_from(p_vehicle_id UUID, p_from_date DATE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT id FROM trips WHERE vehicle_id = p_vehicle_id AND trip_date >= p_from_date ORDER BY trip_date, created_at, id
    LOOP UPDATE trips SET updated_at = NOW() WHERE id = r.id; END LOOP;
END; $$;
REVOKE ALL ON FUNCTION recalculate_vehicle_trips_from(UUID, DATE) FROM PUBLIC, anon, authenticated;

-- Автоматически обновляем начальные показатели следующих месяцев, если они не были
-- явно исправлены пользователем. Ручные значения сохраняются.
CREATE OR REPLACE FUNCTION sync_vehicle_month_openings(p_vehicle_id UUID, p_from_date DATE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    r RECORD;
    v_prev_month DATE;
    v_fuel NUMERIC;
    v_odo NUMERIC;
    v_found BOOLEAN;
BEGIN
    FOR r IN
        SELECT * FROM vehicle_monthly_balances
        WHERE vehicle_id = p_vehicle_id
          AND month_start > date_trunc('month', p_from_date)::date
        ORDER BY month_start
    LOOP
        v_prev_month := (r.month_start - INTERVAL '1 month')::date;
        v_fuel := NULL; v_odo := NULL; v_found := FALSE;

        SELECT t.fuel_left, t.odometer INTO v_fuel, v_odo
        FROM trips t
        WHERE t.vehicle_id = p_vehicle_id
          AND t.trip_date >= v_prev_month AND t.trip_date < r.month_start
        ORDER BY t.trip_date DESC, t.created_at DESC, t.id DESC LIMIT 1;
        v_found := FOUND;

        IF NOT v_found THEN
            SELECT b.opening_fuel, b.opening_odometer INTO v_fuel, v_odo
            FROM vehicle_monthly_balances b
            WHERE b.vehicle_id = p_vehicle_id AND b.month_start = v_prev_month;
            v_found := FOUND;
        END IF;

        IF NOT v_found THEN
            SELECT t.fuel_left, t.odometer INTO v_fuel, v_odo
            FROM trips t
            WHERE t.vehicle_id = p_vehicle_id AND t.trip_date < v_prev_month
            ORDER BY t.trip_date DESC, t.created_at DESC, t.id DESC LIMIT 1;
            v_found := FOUND;
        END IF;

        IF NOT v_found THEN
            SELECT v.initial_fuel, v.odometer_start INTO v_fuel, v_odo
            FROM vehicles v WHERE v.id = p_vehicle_id;
        END IF;

        UPDATE vehicle_monthly_balances b
        SET opening_fuel = CASE WHEN NOT b.opening_fuel_manual THEN COALESCE(v_fuel, 0) ELSE b.opening_fuel END,
            opening_odometer = CASE WHEN NOT b.opening_odometer_manual THEN COALESCE(v_odo, 0) ELSE b.opening_odometer END,
            updated_at = NOW()
        WHERE b.id = r.id
          AND ((NOT b.opening_fuel_manual AND b.opening_fuel IS DISTINCT FROM COALESCE(v_fuel, 0))
            OR (NOT b.opening_odometer_manual AND b.opening_odometer IS DISTINCT FROM COALESCE(v_odo, 0)));

        IF FOUND THEN
            PERFORM recalculate_vehicle_trips_from(p_vehicle_id, r.month_start);
        END IF;
    END LOOP;
END; $$;
REVOKE ALL ON FUNCTION sync_vehicle_month_openings(UUID, DATE) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION trg_recalculate_trips_after_change()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF pg_trigger_depth() > 1 THEN RETURN NULL; END IF;
    IF TG_OP = 'INSERT' THEN
        PERFORM recalculate_vehicle_trips_from(NEW.vehicle_id, NEW.trip_date);
        PERFORM sync_vehicle_month_openings(NEW.vehicle_id, NEW.trip_date);
    ELSIF TG_OP = 'DELETE' THEN
        PERFORM recalculate_vehicle_trips_from(OLD.vehicle_id, OLD.trip_date);
        PERFORM sync_vehicle_month_openings(OLD.vehicle_id, OLD.trip_date);
    ELSIF OLD.vehicle_id IS DISTINCT FROM NEW.vehicle_id THEN
        PERFORM recalculate_vehicle_trips_from(OLD.vehicle_id, OLD.trip_date);
        PERFORM sync_vehicle_month_openings(OLD.vehicle_id, OLD.trip_date);
        PERFORM recalculate_vehicle_trips_from(NEW.vehicle_id, NEW.trip_date);
        PERFORM sync_vehicle_month_openings(NEW.vehicle_id, NEW.trip_date);
    ELSE
        PERFORM recalculate_vehicle_trips_from(NEW.vehicle_id, LEAST(OLD.trip_date, NEW.trip_date));
        PERFORM sync_vehicle_month_openings(NEW.vehicle_id, LEAST(OLD.trip_date, NEW.trip_date));
    END IF;
    RETURN NULL;
END; $$;
REVOKE ALL ON FUNCTION trg_recalculate_trips_after_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trips_recalc_after_delete ON trips; -- заменяем прежний отдельный пересчёт после удаления
DROP TRIGGER IF EXISTS trips_recalculate_after_change ON trips;
CREATE TRIGGER trips_recalculate_after_change AFTER INSERT OR UPDATE OR DELETE ON trips
FOR EACH ROW EXECUTE FUNCTION trg_recalculate_trips_after_change();

CREATE OR REPLACE FUNCTION trg_monthly_balance_recalculate()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF pg_trigger_depth() > 1 THEN RETURN NULL; END IF;
    IF TG_OP = 'DELETE' THEN
        PERFORM recalculate_vehicle_trips_from(OLD.vehicle_id, OLD.month_start);
        PERFORM sync_vehicle_month_openings(OLD.vehicle_id, OLD.month_start);
    ELSE
        PERFORM recalculate_vehicle_trips_from(NEW.vehicle_id, NEW.month_start);
        PERFORM sync_vehicle_month_openings(NEW.vehicle_id, NEW.month_start);
    END IF;
    RETURN NULL;
END; $$;
REVOKE ALL ON FUNCTION trg_monthly_balance_recalculate() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS monthly_balance_recalculate ON vehicle_monthly_balances;
CREATE TRIGGER monthly_balance_recalculate AFTER INSERT OR UPDATE ON vehicle_monthly_balances
FOR EACH ROW EXECUTE FUNCTION trg_monthly_balance_recalculate();

-- Предыдущие показания спидометра: выезд текущего месяца, месячная отметка,
-- предыдущий выезд или исходное значение машины.
CREATE OR REPLACE FUNCTION get_previous_odometer(p_vehicle_id UUID, p_trip_date DATE)
RETURNS NUMERIC LANGUAGE plpgsql STABLE AS $$
DECLARE v_odo NUMERIC; v_month DATE := date_trunc('month', p_trip_date)::date;
BEGIN
    SELECT odometer INTO v_odo FROM trips WHERE vehicle_id = p_vehicle_id AND trip_date >= v_month AND trip_date <= p_trip_date
    ORDER BY trip_date DESC, created_at DESC, id DESC LIMIT 1;
    IF v_odo IS NOT NULL THEN RETURN v_odo; END IF;
    SELECT opening_odometer INTO v_odo FROM vehicle_monthly_balances WHERE vehicle_id = p_vehicle_id AND month_start = v_month;
    IF v_odo IS NOT NULL THEN RETURN v_odo; END IF;
    SELECT odometer INTO v_odo FROM trips WHERE vehicle_id = p_vehicle_id AND trip_date < v_month
    ORDER BY trip_date DESC, created_at DESC, id DESC LIMIT 1;
    IF v_odo IS NOT NULL THEN RETURN v_odo; END IF;
    SELECT odometer_start INTO v_odo FROM vehicles WHERE id = p_vehicle_id;
    RETURN COALESCE(v_odo, 0);
END; $$;
GRANT EXECUTE ON FUNCTION get_previous_odometer(UUID, DATE) TO authenticated;

-- Уточнённый государственный номер АЛ-32 HOWO: МВД420.
DO $$
DECLARE v_vehicle_id UUID; v_unit_id UUID;
BEGIN
    SELECT v.id, v.unit_id INTO v_vehicle_id, v_unit_id
    FROM vehicles v JOIN units u ON u.id = v.unit_id
    WHERE u.name LIKE 'СВПЧ-1 %' AND v.brand = 'АЛ-32 YT32 HOWO T7H FAW'
      AND v.plate = 'HOWO (госномер уточнить)'
    LIMIT 1;

    IF v_vehicle_id IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM vehicles WHERE unit_id = v_unit_id AND plate = 'МВД420' AND id <> v_vehicle_id) THEN
            RAISE EXCEPTION 'В СВПЧ-1 уже существует другой автомобиль с номером МВД420. Уточните карточки техники перед применением миграции.';
        END IF;
        UPDATE vehicles SET plate = 'МВД420',
            notes = 'Госномер уточнён: МВД420. ' || COALESCE(notes, '')
        WHERE id = v_vehicle_id;
    END IF;
END;
$$;
