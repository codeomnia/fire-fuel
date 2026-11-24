-- ============================================================
-- Миграция 006: исправление calculate_fuel_used
-- Ошибка: «column reference "order_id" is ambiguous». Выходные параметры
-- функции (fuel_used, order_id, season) совпадают с именами колонок
-- fuel_norms/fuel_orders, из-за чего расчёт падал, как только в БД появлялись приказы.
-- Исправление: #variable_conflict use_column (v_* переменные не затрагиваются).
-- ============================================================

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
#variable_conflict use_column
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

GRANT EXECUTE ON FUNCTION calculate_fuel_used(UUID, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT) TO authenticated;
