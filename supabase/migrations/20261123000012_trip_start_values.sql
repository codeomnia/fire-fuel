-- ============================================================
-- Миграция 012: убираем ёмкость бака из справочника; начальные значения вводятся при выезде
-- ============================================================
ALTER TABLE vehicles ALTER COLUMN tank_capacity DROP NOT NULL;
UPDATE vehicles SET tank_capacity = NULL WHERE tank_capacity = 400;  -- временные значения из сида

ALTER TABLE trips ADD COLUMN IF NOT EXISTS fuel_start NUMERIC(10,2);
ALTER TABLE trips ADD COLUMN IF NOT EXISTS fuel_start_manual BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS odometer_start NUMERIC(12,1);

CREATE OR REPLACE FUNCTION trg_trips_calculate_fuel()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_calc RECORD; v_prev_left NUMERIC; v_calc_left NUMERIC; v_tank_capacity NUMERIC; v_season_param TEXT;
BEGIN
    v_season_param := NEW.season_override;

    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NOT NEW.fuel_used_manual) THEN
        SELECT * INTO v_calc FROM calculate_fuel_used(
            NEW.vehicle_id, NEW.trip_date, NEW.distance,
            NEW.pump_min, NEW.no_pump_min, NEW.shift_duty_min, v_season_param);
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
        FROM calculate_fuel_used(NEW.vehicle_id, NEW.trip_date, NEW.distance,
            NEW.pump_min, NEW.no_pump_min, NEW.shift_duty_min, v_season_param);
    END IF;

    IF NEW.fuel_start_manual THEN
        -- остаток на начало введён вручную (первый выезд машины или исправление)
        IF NEW.fuel_start IS NULL THEN RAISE EXCEPTION 'Укажите остаток топлива на начало'; END IF;
        v_prev_left := NEW.fuel_start;
    ELSE
        v_prev_left := get_previous_fuel_left(NEW.vehicle_id, NEW.trip_date,
            CASE WHEN TG_OP = 'UPDATE' THEN NEW.id ELSE NULL END);
    END IF;
    NEW.fuel_start := ROUND(v_prev_left, 2);
    IF NEW.odometer_start IS NOT NULL AND NEW.odometer < NEW.odometer_start THEN
        RAISE EXCEPTION 'Показания спидометра на конец (%) меньше, чем на начало (%)', NEW.odometer, NEW.odometer_start;
    END IF;
    v_calc_left := ROUND(v_prev_left + COALESCE(NEW.fuel_filled, 0) - COALESCE(NEW.fuel_used, 0), 2);
    NEW.fuel_left_calculated := v_calc_left;

    IF NEW.fuel_left_manual THEN
        -- остаток введён вручную (замер): он становится точкой отсчёта для следующих выездов
        IF NEW.fuel_left IS NULL THEN
            RAISE EXCEPTION 'Укажите остаток в баке';
        END IF;
        NEW.fuel_left := ROUND(NEW.fuel_left, 2);
    ELSE
        NEW.fuel_left := v_calc_left;
    END IF;

    SELECT tank_capacity INTO v_tank_capacity FROM vehicles WHERE id = NEW.vehicle_id;
    IF NEW.fuel_left < 0 THEN
        RAISE EXCEPTION 'Остаток топлива не может быть отрицательным (получено: %). Проверьте заправку и расход.', NEW.fuel_left;
    END IF;
    IF v_tank_capacity IS NOT NULL AND NEW.fuel_left > v_tank_capacity THEN
        RAISE EXCEPTION 'Остаток топлива (% л) превышает ёмкость бака (% л)', NEW.fuel_left, v_tank_capacity;
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

