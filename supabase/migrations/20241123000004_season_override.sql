-- ============================================================
-- Миграция 004: Ручной выбор сезона (зима/лето) при вводе выезда
-- ============================================================

ALTER TABLE trips
    ADD COLUMN IF NOT EXISTS season_override TEXT
    CHECK (season_override IS NULL OR season_override IN ('summer', 'winter'));

COMMENT ON COLUMN trips.season_override IS
    'Ручной выбор сезона норм: summer/winter. NULL = определять автоматически по дате выезда';

CREATE OR REPLACE FUNCTION calculate_fuel_used(
    p_vehicle_id UUID,
    p_trip_date DATE,
    p_distance NUMERIC,
    p_pump_min NUMERIC,
    p_no_pump_min NUMERIC,
    p_shift_duty_min NUMERIC,
    p_season TEXT DEFAULT NULL
)
RETURNS TABLE (
    fuel_used NUMERIC,
    order_id UUID,
    season TEXT
)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    v_season TEXT;
    v_order_id UUID;
    v_norm_shift NUMERIC := 0;
    v_norm_pump NUMERIC := 0;
    v_norm_no_pump NUMERIC := 0;
    v_norm_mileage NUMERIC := 0;
    v_unit_shift TEXT;
    v_total NUMERIC := 0;
BEGIN
    IF p_season IN ('summer', 'winter') THEN
        v_season := p_season;
    ELSE
        v_season := get_season_for_date(p_trip_date);
    END IF;

    v_order_id := get_active_fuel_order(p_trip_date, v_season);

    IF v_order_id IS NULL THEN
        v_order_id := get_active_fuel_order(p_trip_date, NULL);
        IF v_order_id IS NOT NULL THEN
            SELECT season INTO v_season FROM fuel_orders WHERE id = v_order_id;
        END IF;
    END IF;

    IF v_order_id IS NULL THEN
        RETURN QUERY SELECT 0::NUMERIC, NULL::UUID, v_season;
        RETURN;
    END IF;

    SELECT
        COALESCE(MAX(CASE WHEN work_type = 'shift' THEN norm END), 0),
        COALESCE(MAX(CASE WHEN work_type = 'pump' THEN norm END), 0),
        COALESCE(MAX(CASE WHEN work_type = 'no_pump' THEN norm END), 0),
        COALESCE(MAX(CASE WHEN work_type = 'mileage' THEN norm END), 0),
        MAX(CASE WHEN work_type = 'shift' THEN unit END)
    INTO v_norm_shift, v_norm_pump, v_norm_no_pump, v_norm_mileage, v_unit_shift
    FROM fuel_norms
    WHERE order_id = v_order_id AND vehicle_id = p_vehicle_id;

    IF p_shift_duty_min > 0 AND v_norm_shift > 0 THEN
        IF v_unit_shift = 'л/мин' THEN
            v_total := v_total + (p_shift_duty_min * v_norm_shift);
        ELSE
            v_total := v_total + v_norm_shift;
        END IF;
    END IF;

    v_total := v_total + (p_pump_min * v_norm_pump);
    v_total := v_total + (p_no_pump_min * v_norm_no_pump);

    IF v_norm_mileage > 0 AND p_distance > 0 THEN
        v_total := v_total + (p_distance / 100.0 * v_norm_mileage);
    END IF;

    RETURN QUERY SELECT ROUND(v_total, 2), v_order_id, v_season;
END;
$$;

COMMENT ON FUNCTION calculate_fuel_used IS
    'Расход по нормам. p_season: summer/winter — ручной выбор; NULL — авто по дате';

CREATE OR REPLACE FUNCTION calculate_fuel_used(
    p_vehicle_id UUID,
    p_trip_date DATE,
    p_distance NUMERIC,
    p_pump_min NUMERIC,
    p_no_pump_min NUMERIC,
    p_shift_duty_min NUMERIC
)
RETURNS TABLE (
    fuel_used NUMERIC,
    order_id UUID,
    season TEXT
)
LANGUAGE sql
STABLE
AS $$
    SELECT * FROM calculate_fuel_used(
        p_vehicle_id, p_trip_date, p_distance,
        p_pump_min, p_no_pump_min, p_shift_duty_min, NULL
    );
$$;

CREATE OR REPLACE FUNCTION trg_trips_calculate_fuel()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_calc RECORD;
    v_prev_left NUMERIC;
    v_tank_capacity NUMERIC;
    v_season_param TEXT;
BEGIN
    v_season_param := NEW.season_override;

    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NOT NEW.fuel_used_manual) THEN
        SELECT * INTO v_calc
        FROM calculate_fuel_used(
            NEW.vehicle_id,
            NEW.trip_date,
            NEW.distance,
            NEW.pump_min,
            NEW.no_pump_min,
            NEW.shift_duty_min,
            v_season_param
        );

        NEW.fuel_used := v_calc.fuel_used;
        NEW.applied_order_id := v_calc.order_id;
        NEW.applied_season := v_calc.season;
        NEW.fuel_used_manual := FALSE;
        NEW.fuel_used_reason := NULL;
    ELSIF TG_OP = 'UPDATE' AND NEW.fuel_used_manual THEN
        IF NEW.fuel_used_reason IS NULL OR TRIM(NEW.fuel_used_reason) = '' THEN
            RAISE EXCEPTION 'При ручной корректировке расхода топлива обязательно указать причину (fuel_used_reason)';
        END IF;
        SELECT order_id, season INTO NEW.applied_order_id, NEW.applied_season
        FROM calculate_fuel_used(
            NEW.vehicle_id, NEW.trip_date, NEW.distance,
            NEW.pump_min, NEW.no_pump_min, NEW.shift_duty_min,
            v_season_param
        );
    END IF;

    v_prev_left := get_previous_fuel_left(
        NEW.vehicle_id,
        NEW.trip_date,
        CASE WHEN TG_OP = 'UPDATE' THEN NEW.id ELSE NULL END
    );

    NEW.fuel_left := ROUND(
        v_prev_left + COALESCE(NEW.fuel_filled, 0) - COALESCE(NEW.fuel_used, 0),
        2
    );

    SELECT tank_capacity INTO v_tank_capacity FROM vehicles WHERE id = NEW.vehicle_id;

    IF NEW.fuel_left < 0 THEN
        RAISE EXCEPTION 'Остаток топлива не может быть отрицательным (получено: %). Проверьте заправку и расход.', NEW.fuel_left;
    END IF;

    IF NEW.fuel_left > v_tank_capacity THEN
        RAISE EXCEPTION 'Остаток топлива (%.2f л) превышает ёмкость бака (%.2f л)', NEW.fuel_left, v_tank_capacity;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

GRANT EXECUTE ON FUNCTION calculate_fuel_used(UUID, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION calculate_fuel_used(UUID, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC) TO authenticated;
