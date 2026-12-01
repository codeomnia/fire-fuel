-- ============================================================
-- Миграция: смена караула считается по собственной ставке машины (л/мин)
-- ============================================================
-- Причина: сейчас минуты смены суммируются с «работой без насоса» и умножаются на норму «без насоса».
-- Для МВД 445 (СВПЧ-7) это даёт 5 × 0,15 = 0,75 л, а в эксплуатационной карточке за каждую смену
-- записано 0,6 л (5 мин × 0,12 л/мин), при этом «без насоса» в той же карточке считается по 0,15 л/мин.
-- Новая логика: есть норма 'shift' у машины -> минуты смены × эта ставка; нет -> как раньше (по норме «без насоса»).
-- Нормы «без насоса», пробега и насоса не меняются.

ALTER TABLE fuel_norms DROP CONSTRAINT IF EXISTS fuel_norms_work_type_check;
ALTER TABLE fuel_norms ADD CONSTRAINT fuel_norms_work_type_check
    CHECK (work_type IN ('shift', 'pump', 'no_pump', 'mileage', 'city', 'highway'));

CREATE OR REPLACE FUNCTION calculate_fuel_used(
    p_vehicle_id UUID, p_trip_date DATE, p_city_km NUMERIC, p_highway_km NUMERIC,
    p_pump_min NUMERIC, p_no_pump_min NUMERIC, p_shift_min NUMERIC, p_season TEXT DEFAULT NULL
)
RETURNS TABLE (fuel_used NUMERIC, order_id UUID, season TEXT)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
DECLARE
    v_season TEXT; v_order_id UUID;
    v_norm_city NUMERIC := 0; v_norm_hw NUMERIC := 0; v_norm_pump NUMERIC := 0;
    v_norm_nopump NUMERIC := 0; v_norm_shift NUMERIC := 0; v_unit_shift TEXT;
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
        COALESCE(MAX(CASE WHEN work_type = 'city'    THEN norm END), 0),
        COALESCE(MAX(CASE WHEN work_type = 'highway' THEN norm END), 0),
        COALESCE(MAX(CASE WHEN work_type = 'pump'    THEN norm END), 0),
        COALESCE(MAX(CASE WHEN work_type = 'no_pump' THEN norm END), 0),
        COALESCE(MAX(CASE WHEN work_type = 'shift'   THEN norm END), 0),
        MAX(CASE WHEN work_type = 'shift' THEN unit END)
    INTO v_norm_city, v_norm_hw, v_norm_pump, v_norm_nopump, v_norm_shift, v_unit_shift
    FROM fuel_norms
    WHERE order_id = v_order_id AND vehicle_id = p_vehicle_id;

    IF v_norm_city > 0 AND COALESCE(p_city_km, 0) > 0 THEN
        v_total := v_total + p_city_km * v_norm_city / 100.0;
    END IF;
    IF v_norm_hw > 0 AND COALESCE(p_highway_km, 0) > 0 THEN
        v_total := v_total + p_highway_km * v_norm_hw / 100.0;
    END IF;
    IF v_norm_pump > 0 AND COALESCE(p_pump_min, 0) > 0 THEN
        v_total := v_total + p_pump_min * v_norm_pump;
    END IF;
    IF v_norm_nopump > 0 AND COALESCE(p_no_pump_min, 0) > 0 THEN
        v_total := v_total + p_no_pump_min * v_norm_nopump;
    END IF;

    IF COALESCE(p_shift_min, 0) > 0 THEN
        IF v_norm_shift > 0 THEN
            IF v_unit_shift = 'л/смена' THEN
                v_total := v_total + v_norm_shift;
            ELSE
                v_total := v_total + p_shift_min * v_norm_shift;
            END IF;
        ELSIF v_norm_nopump > 0 THEN
            v_total := v_total + p_shift_min * v_norm_nopump;  -- отдельной ставки смены нет: прежнее поведение
        END IF;
    END IF;

    RETURN QUERY SELECT ROUND(v_total, 3), v_order_id, v_season;
END;
$$;
GRANT EXECUTE ON FUNCTION calculate_fuel_used(UUID, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT) TO authenticated;

-- Ставки смены караула для СВПЧ-7 по эксплуатационным карточкам (ноябрь 2026)
INSERT INTO fuel_norms (order_id, vehicle_id, work_type, norm, unit)
SELECT o.id, v.id, 'shift', s.rate, 'л/мин'
FROM (VALUES ('МВД445', 0.12), ('МВД472', 0.15), ('МВД473', 0.15), ('МВД474', 0.15)) AS s(plate, rate)
JOIN vehicles v ON REPLACE(v.plate, ' ', '') = s.plate
JOIN fuel_orders o ON o.valid_from <= DATE '2026-12-31' AND o.valid_to >= DATE '2026-01-01'
ON CONFLICT (order_id, vehicle_id, work_type) DO UPDATE SET norm = EXCLUDED.norm, unit = 'л/мин';

-- Нормативные минуты смены (кнопка «+ Смена караула»), если ещё не заданы
UPDATE vehicles v SET shift_minutes = s.mins
FROM (VALUES ('МВД445', 5), ('МВД472', 3), ('МВД473', 3), ('МВД474', 3)) AS s(plate, mins)
WHERE REPLACE(v.plate, ' ', '') = s.plate AND v.shift_minutes IS NULL;
