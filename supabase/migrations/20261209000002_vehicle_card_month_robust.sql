-- ============================================================
-- Карточка эксплуатации: устойчивая версия функции vehicle_cards_month
--
-- Зачем эта миграция:
-- первая версия функции (20261209000001) читала столбцы trips напрямую
-- (fuel_left_calculated, fuel_start, odometer_start, city_km, highway_km).
-- Если в базе нет хотя бы одного из этих столбцов (миграции применены
-- не полностью), вызов падал, и страница «Выезд» уходила в запасной режим
-- с общим сообщением «Функция карточек в базе ещё не создана».
--
-- Теперь выезды читаются через to_jsonb(t): функция отдаёт то, что реально
-- есть в базе, и не падает из-за отсутствующих столбцов. Формат ответа
-- (ключи карточки и выезда) не изменился.
--
-- Порядок применения: после 20261209000001_vehicle_card_month.sql.
-- Миграция идемпотентна — её можно применить повторно.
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
    v_start DATE := date_trunc('month', COALESCE(p_month, CURRENT_DATE))::date;
    v_next  DATE := (date_trunc('month', COALESCE(p_month, CURRENT_DATE)) + INTERVAL '1 month')::date;
    v_cards JSONB;
BEGIN
    WITH trip_json AS (
        SELECT t.vehicle_id, to_jsonb(t) AS tj
        FROM public.trips t
        WHERE t.trip_date >= v_start AND t.trip_date < v_next
    )
    SELECT COALESCE(jsonb_agg(card ORDER BY card->>'plate'), '[]'::jsonb)
      INTO v_cards
      FROM (
        SELECT jsonb_build_object(
            'vehicle_id', vb.id,
            'plate', vb.plate,
            'brand', vb.brand,
            'vehicle_type', vb.vehicle_type,
            'fuel_type', vb.fuel_type,
            'tank_capacity', vb.tank_capacity,
            'unit_name', vb.unit_name,
            'opening_fuel', COALESCE((vb.bj->>'opening_fuel')::numeric, prev_t.fuel_left, vb.initial_fuel, 0),
            'opening_odometer', COALESCE((vb.bj->>'opening_odometer')::numeric, prev_t.odometer, vb.odometer_start, 0),
            'balance_id', vb.balance_id,
            'has_opening', (vb.balance_id IS NOT NULL),
            'opening_fuel_manual', COALESCE((vb.bj->>'opening_fuel_manual')::boolean, FALSE),
            'opening_odometer_manual', COALESCE((vb.bj->>'opening_odometer_manual')::boolean, FALSE),
            'filled_auto', COALESCE(m.filled_total, 0),
            'filled_total', CASE
                WHEN COALESCE((vb.bj->>'month_fuel_filled_manual')::boolean, FALSE)
                    THEN COALESCE((vb.bj->>'month_fuel_filled')::numeric, 0)
                ELSE COALESCE(m.filled_total, 0)
            END,
            'filled_manual', COALESCE((vb.bj->>'month_fuel_filled_manual')::boolean, FALSE),
            'used_total', COALESCE(m.used_total, 0),
            'km_total', COALESCE(m.km_total, 0),
            'minutes_total', COALESCE(m.minutes_total, 0),
            'closing_fuel', COALESCE(last_t.fuel_left, (vb.bj->>'opening_fuel')::numeric, prev_t.fuel_left, vb.initial_fuel, 0),
            'closing_odometer', COALESCE(last_t.odometer, (vb.bj->>'opening_odometer')::numeric, prev_t.odometer, vb.odometer_start, 0),
            'last_trip_date', last_t.trip_date,
            'trips_count', COALESCE(m.trips_count, 0),
            'trips', COALESCE(m.trips, '[]'::jsonb)
        ) AS card
        FROM (
            SELECT v.id,
                   v.plate,
                   v.brand,
                   v.vehicle_type,
                   v.fuel_type,
                   v.tank_capacity,
                   v.initial_fuel,
                   v.odometer_start,
                   u.name AS unit_name,
                   b.id AS balance_id,
                   to_jsonb(b) AS bj
            FROM public.vehicles v
            JOIN public.units u ON u.id = v.unit_id
            LEFT JOIN public.vehicle_monthly_balances b
                   ON b.vehicle_id = v.id AND b.month_start = v_start
            WHERE v.id = ANY(p_vehicle_ids)
              AND public.can_access_unit(v.unit_id)
        ) vb
        LEFT JOIN LATERAL (
            SELECT t.fuel_left, t.odometer
            FROM public.trips t
            WHERE t.vehicle_id = vb.id AND t.trip_date < v_start
            ORDER BY t.trip_date DESC, t.created_at DESC, t.id DESC
            LIMIT 1
        ) prev_t ON TRUE
        LEFT JOIN LATERAL (
            SELECT COUNT(*)::int AS trips_count,
                   COALESCE(SUM((tj->>'fuel_filled')::numeric), 0) AS filled_total,
                   COALESCE(SUM((tj->>'fuel_used')::numeric), 0) AS used_total,
                   COALESCE(SUM(COALESCE((tj->>'city_km')::numeric, 0)
                              + COALESCE((tj->>'highway_km')::numeric, 0)), 0) AS km_total,
                   COALESCE(SUM(COALESCE((tj->>'pump_min')::numeric, 0)
                              + COALESCE((tj->>'no_pump_min')::numeric, 0)
                              + COALESCE((tj->>'shift_duty_min')::numeric, 0)), 0) AS minutes_total,
                   jsonb_agg(jsonb_build_object(
                       'id', tj->'id',
                       'trip_date', tj->'trip_date',
                       'work_description', tj->'work_description',
                       'city_km', COALESCE((tj->>'city_km')::numeric, 0),
                       'highway_km', COALESCE((tj->>'highway_km')::numeric, 0),
                       'distance', COALESCE((tj->>'distance')::numeric,
                                            COALESCE((tj->>'city_km')::numeric, 0)
                                          + COALESCE((tj->>'highway_km')::numeric, 0)),
                       'pump_min', COALESCE((tj->>'pump_min')::numeric, 0),
                       'no_pump_min', COALESCE((tj->>'no_pump_min')::numeric, 0),
                       'shift_duty_min', COALESCE((tj->>'shift_duty_min')::numeric, 0),
                       'odometer', tj->'odometer',
                       'odometer_start', tj->'odometer_start',
                       'fuel_filled', tj->'fuel_filled',
                       'fuel_start', tj->'fuel_start',
                       'fuel_used', tj->'fuel_used',
                       'fuel_left', tj->'fuel_left',
                       'fuel_left_manual', COALESCE((tj->>'fuel_left_manual')::boolean, FALSE),
                       'fuel_left_calculated', tj->'fuel_left_calculated',
                       'fuel_used_manual', COALESCE((tj->>'fuel_used_manual')::boolean, FALSE),
                       'season_override', tj->'season_override',
                       'applied_order_id', tj->'applied_order_id',
                       'applied_season', tj->'applied_season',
                       'created_by', tj->'created_by',
                       'created_at', tj->'created_at'
                   ) ORDER BY (tj->>'trip_date'), (tj->>'created_at'), (tj->>'id')) AS trips
            FROM trip_json tj
            WHERE tj.vehicle_id = vb.id
        ) m ON TRUE
        LEFT JOIN LATERAL (
            SELECT t.fuel_left, t.odometer, t.trip_date
            FROM public.trips t
            WHERE t.vehicle_id = vb.id AND t.trip_date >= v_start AND t.trip_date < v_next
            ORDER BY t.trip_date DESC, t.created_at DESC, t.id DESC
            LIMIT 1
        ) last_t ON TRUE
      ) s;

    RETURN v_cards;
END;
$$;

REVOKE ALL ON FUNCTION public.vehicle_cards_month(UUID[], DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vehicle_cards_month(UUID[], DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vehicle_cards_month(UUID[], DATE) TO service_role;

COMMIT;
