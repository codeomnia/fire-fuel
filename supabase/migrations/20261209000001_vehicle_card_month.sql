-- ============================================================
-- Карточка эксплуатации по машине за месяц (страница «Выезд»)
-- ============================================================
-- Цель: отдавать для вкладок по автомобилям всю карточку одним запросом:
--   * месячные показатели (остаток на 1-е число, заправлено за месяц,
--     остаток на 1-е число следующего месяца, спидометр в начале/конце месяца);
--   * список выездов месяца в том же составе, что и таблица ЭК.
--
-- Новых таблиц нет: всё собирается из trips и vehicle_monthly_balances.
-- Добавлено два столбца в vehicle_monthly_balances, чтобы «заправлено за
-- отчётный месяц» можно было зафиксировать вручную (например, заправка без
-- выезда). По умолчанию month_fuel_filled_manual = FALSE и значение берётся
-- как сумма заправок по выездам месяца — как в книге Excel.
--
-- Доступ: функция SECURITY DEFINER, но выезды отбираются только по
-- подразделениям, доступным пользователю (can_access_unit).
-- ============================================================

BEGIN;

ALTER TABLE public.vehicle_monthly_balances
    ADD COLUMN IF NOT EXISTS month_fuel_filled NUMERIC(10,3);
ALTER TABLE public.vehicle_monthly_balances
    ADD COLUMN IF NOT EXISTS month_fuel_filled_manual BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION public.vehicle_cards_month(p_vehicle_ids UUID[], p_month DATE)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_start DATE := date_trunc('month', p_month)::date;
    v_next  DATE := (date_trunc('month', p_month) + INTERVAL '1 month')::date;
    v_cards JSONB;
BEGIN
    SELECT COALESCE(jsonb_agg(card ORDER BY card->>'plate'), '[]'::jsonb)
      INTO v_cards
      FROM (
        SELECT jsonb_build_object(
            'vehicle_id', v.id,
            'plate', v.plate,
            'brand', v.brand,
            'vehicle_type', v.vehicle_type,
            'fuel_type', v.fuel_type,
            'tank_capacity', v.tank_capacity,
            'unit_name', u.name,
            'opening_fuel', COALESCE(b.opening_fuel, prev_t.fuel_left, v.initial_fuel, 0),
            'opening_odometer', COALESCE(b.opening_odometer, prev_t.odometer, v.odometer_start, 0),
            'balance_id', b.id,
            'has_opening', (b.id IS NOT NULL),
            'opening_fuel_manual', COALESCE(b.opening_fuel_manual, FALSE),
            'opening_odometer_manual', COALESCE(b.opening_odometer_manual, FALSE),
            'filled_auto', COALESCE(m.filled_total, 0),
            'filled_total', CASE
                WHEN COALESCE(b.month_fuel_filled_manual, FALSE)
                    THEN COALESCE(b.month_fuel_filled, 0)
                ELSE COALESCE(m.filled_total, 0)
            END,
            'filled_manual', COALESCE(b.month_fuel_filled_manual, FALSE),
            'used_total', COALESCE(m.used_total, 0),
            'km_total', COALESCE(m.km_total, 0),
            'minutes_total', COALESCE(m.minutes_total, 0),
            'closing_fuel', COALESCE(last_t.fuel_left, b.opening_fuel, prev_t.fuel_left, v.initial_fuel, 0),
            'closing_odometer', COALESCE(last_t.odometer, b.opening_odometer, prev_t.odometer, v.odometer_start, 0),
            'last_trip_date', last_t.trip_date,
            'trips_count', COALESCE(m.trips_count, 0),
            'trips', COALESCE(m.trips, '[]'::jsonb)
        ) AS card
        FROM public.vehicles v
        JOIN public.units u ON u.id = v.unit_id
        LEFT JOIN public.vehicle_monthly_balances b
               ON b.vehicle_id = v.id AND b.month_start = v_start
        LEFT JOIN LATERAL (
            SELECT t.fuel_left, t.odometer
            FROM public.trips t
            WHERE t.vehicle_id = v.id AND t.trip_date < v_start
            ORDER BY t.trip_date DESC, t.created_at DESC, t.id DESC
            LIMIT 1
        ) prev_t ON TRUE
        LEFT JOIN LATERAL (
            SELECT COUNT(*)::int AS trips_count,
                   COALESCE(SUM(t.fuel_filled), 0) AS filled_total,
                   COALESCE(SUM(t.fuel_used), 0) AS used_total,
                   COALESCE(SUM(t.city_km + t.highway_km), 0) AS km_total,
                   COALESCE(SUM(t.pump_min + t.no_pump_min + t.shift_duty_min), 0) AS minutes_total,
                   jsonb_agg(jsonb_build_object(
                       'id', t.id,
                       'trip_date', t.trip_date,
                       'work_description', t.work_description,
                       'city_km', t.city_km,
                       'highway_km', t.highway_km,
                       'distance', t.city_km + t.highway_km,
                       'pump_min', t.pump_min,
                       'no_pump_min', t.no_pump_min,
                       'shift_duty_min', t.shift_duty_min,
                       'odometer', t.odometer,
                       'odometer_start', t.odometer_start,
                       'fuel_filled', t.fuel_filled,
                       'fuel_start', t.fuel_start,
                       'fuel_used', t.fuel_used,
                       'fuel_left', t.fuel_left,
                       'fuel_left_manual', t.fuel_left_manual,
                       'fuel_left_calculated', t.fuel_left_calculated,
                       'fuel_used_manual', t.fuel_used_manual,
                       'season_override', t.season_override,
                       'applied_order_id', t.applied_order_id,
                       'applied_season', t.applied_season,
                       'created_by', t.created_by,
                       'created_at', t.created_at
                   ) ORDER BY t.trip_date, t.created_at, t.id) AS trips
            FROM public.trips t
            WHERE t.vehicle_id = v.id AND t.trip_date >= v_start AND t.trip_date < v_next
        ) m ON TRUE
        LEFT JOIN LATERAL (
            SELECT t.fuel_left, t.odometer, t.trip_date
            FROM public.trips t
            WHERE t.vehicle_id = v.id AND t.trip_date >= v_start AND t.trip_date < v_next
            ORDER BY t.trip_date DESC, t.created_at DESC, t.id DESC
            LIMIT 1
        ) last_t ON TRUE
        WHERE v.id = ANY(p_vehicle_ids)
          AND public.can_access_unit(v.unit_id)
      ) s;

    RETURN v_cards;
END;
$$;

REVOKE ALL ON FUNCTION public.vehicle_cards_month(UUID[], DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vehicle_cards_month(UUID[], DATE) TO authenticated;

COMMIT;
