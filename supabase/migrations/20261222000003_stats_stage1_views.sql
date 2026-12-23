-- ============================================================
-- Сводка (этап 1): read-only представления для графика и ленты внимания
-- 1) fuel_stats_balance_series — остаток на конец дня/периода по топливу
--    через существующую vehicle_fuel_left (ручные коррекции учитываются).
-- 2) fuel_stats_attention — активность машин за период, выезды без приказа,
--    незакрытые подразделения за предыдущий месяц.
-- Расчёты норм, таблицы и права не меняются: доступ ограничен stats_scope_ids.
-- ============================================================

CREATE OR REPLACE FUNCTION public.fuel_stats_balance_series(
    p_gran TEXT,
    p_from DATE,
    p_to DATE,
    p_unit_ids UUID[] DEFAULT NULL
)
RETURNS TABLE (bucket DATE, diesel_left NUMERIC, petrol_left NUMERIC)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
    v_ids UUID[] := stats_scope_ids(p_unit_ids);
BEGIN
    IF p_gran NOT IN ('day', 'week', 'month', 'year') THEN
        RAISE EXCEPTION 'Недопустимая гранулярность';
    END IF;

    RETURN QUERY
    WITH buckets AS (
        SELECT
            g::date AS bucket,
            LEAST(
                p_to,
                (NOW() AT TIME ZONE 'Europe/Chisinau')::date,
                (date_trunc(p_gran, g) + ('1 ' || p_gran)::interval - INTERVAL '1 day')::date
            ) AS as_of
        FROM generate_series(
            date_trunc(p_gran, p_from)::date,
            date_trunc(p_gran, p_to)::date,
            ('1 ' || p_gran)::interval
        ) g
        WHERE g::date <= LEAST(p_to, (NOW() AT TIME ZONE 'Europe/Chisinau')::date)
    )
    SELECT
        b.bucket,
        COALESCE(SUM(CASE WHEN fuel_kind(v.fuel_type) = 'diesel'
            THEN vehicle_fuel_left(v.id, b.as_of) ELSE 0 END), 0)::numeric AS diesel_left,
        COALESCE(SUM(CASE WHEN fuel_kind(v.fuel_type) = 'petrol'
            THEN vehicle_fuel_left(v.id, b.as_of) ELSE 0 END), 0)::numeric AS petrol_left
    FROM buckets b
    LEFT JOIN vehicles v ON v.is_active = TRUE
        AND fuel_kind(v.fuel_type) IN ('diesel', 'petrol')
        AND (v_ids IS NULL OR v.unit_id = ANY (v_ids))
    GROUP BY b.bucket
    ORDER BY b.bucket;
END;
$$;

CREATE OR REPLACE FUNCTION public.fuel_stats_attention(
    p_from DATE,
    p_to DATE,
    p_unit_ids UUID[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_ids UUID[] := stats_scope_ids(p_unit_ids);
    v_prev_month DATE := (date_trunc('month', p_to) - INTERVAL '1 month')::date;
    v_vehicles JSONB;
    v_no_order BIGINT;
    v_unclosed JSONB;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'vehicle_id', v.id,
        'unit_id', v.unit_id,
        'unit_name', u.name,
        'plate', v.plate,
        'brand', v.brand,
        'fuel_type', v.fuel_type,
        'tank_capacity', v.tank_capacity,
        'is_active', v.is_active,
        'fuel_left', vehicle_fuel_left(v.id, p_to),
        'trips_count', COALESCE(tr.trips_count, 0),
        'diesel_used', COALESCE(tr.diesel_used, 0),
        'petrol_used', COALESCE(tr.petrol_used, 0)
    ) ORDER BY u.name, v.plate), '[]'::jsonb)
    INTO v_vehicles
    FROM vehicles v
    JOIN units u ON u.id = v.unit_id
    LEFT JOIN (
        SELECT
            t.vehicle_id,
            count(*)::bigint AS trips_count,
            COALESCE(SUM(CASE WHEN fuel_kind(tv.fuel_type) = 'diesel' THEN t.fuel_used ELSE 0 END), 0)::numeric AS diesel_used,
            COALESCE(SUM(CASE WHEN fuel_kind(tv.fuel_type) = 'petrol' THEN t.fuel_used ELSE 0 END), 0)::numeric AS petrol_used
        FROM trips t
        JOIN vehicles tv ON tv.id = t.vehicle_id
        WHERE t.trip_date BETWEEN p_from AND p_to
        GROUP BY t.vehicle_id
    ) tr ON tr.vehicle_id = v.id
    WHERE v.is_active = TRUE
      AND (v_ids IS NULL OR v.unit_id = ANY (v_ids));

    SELECT count(*)
    INTO v_no_order
    FROM trips t
    JOIN vehicles v ON v.id = t.vehicle_id
    WHERE t.trip_date BETWEEN p_from AND p_to
      AND t.applied_order_id IS NULL
      AND (v_ids IS NULL OR v.unit_id = ANY (v_ids));

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', u.id,
        'name', u.name,
        'trips_count', (
            SELECT count(*)
            FROM trips t
            JOIN vehicles v ON v.id = t.vehicle_id
            WHERE v.unit_id = u.id
              AND t.trip_date >= v_prev_month
              AND t.trip_date < (v_prev_month + INTERVAL '1 month')::date
        )
    ) ORDER BY u.name), '[]'::jsonb)
    INTO v_unclosed
    FROM units u
    WHERE u.is_active = TRUE
      AND (v_ids IS NULL OR u.id = ANY (v_ids))
      AND NOT EXISTS (
          SELECT 1
          FROM closed_periods cp
          WHERE cp.unit_id = u.id
            AND cp.year = EXTRACT(YEAR FROM v_prev_month)::int
            AND cp.month = EXTRACT(MONTH FROM v_prev_month)::int
      );

    RETURN jsonb_build_object(
        'vehicles', v_vehicles,
        'no_order_trips', v_no_order,
        'unclosed_month', v_prev_month,
        'unclosed_units', v_unclosed
    );
END;
$$;

REVOKE ALL ON FUNCTION public.fuel_stats_balance_series(TEXT, DATE, DATE, UUID[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fuel_stats_attention(DATE, DATE, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fuel_stats_balance_series(TEXT, DATE, DATE, UUID[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fuel_stats_attention(DATE, DATE, UUID[]) TO authenticated;
