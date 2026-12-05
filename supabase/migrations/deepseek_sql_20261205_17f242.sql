-- Пересоздаем функции статистики с разделением на ДТ и Бензин (petrol/diesel)
DROP FUNCTION IF EXISTS public.fuel_stats_summary(uuid);
DROP FUNCTION IF EXISTS public.fuel_stats_series(text, date, date, uuid);
DROP FUNCTION IF EXISTS public.fuel_stats_breakdown(date, date, uuid);

-- 1. Сводка (Сегодня, Неделя, Месяц, Год)
CREATE OR REPLACE FUNCTION public.fuel_stats_summary(p_unit uuid DEFAULT NULL::uuid)
RETURNS TABLE(period text, diesel_used numeric, petrol_used numeric, diesel_filled numeric, petrol_filled numeric, trips bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE 
  v_unit UUID := stats_scope(p_unit); 
  v_today DATE := (NOW() AT TIME ZONE 'Europe/Chisinau')::date;
BEGIN
    RETURN QUERY
    SELECT x.p, 
           COALESCE(SUM(CASE WHEN v.fuel_type = 'ДТ' THEN t.fuel_used ELSE 0 END), 0)::numeric,
           COALESCE(SUM(CASE WHEN v.fuel_type != 'ДТ' THEN t.fuel_used ELSE 0 END), 0)::numeric,
           COALESCE(SUM(CASE WHEN v.fuel_type = 'ДТ' THEN t.fuel_filled ELSE 0 END), 0)::numeric,
           COALESCE(SUM(CASE WHEN v.fuel_type != 'ДТ' THEN t.fuel_filled ELSE 0 END), 0)::numeric,
           COUNT(t.id)
    FROM (VALUES ('day', v_today), ('week', date_trunc('week', v_today)::date),
                 ('month', date_trunc('month', v_today)::date), ('year', date_trunc('year', v_today)::date)) AS x(p, d)
    LEFT JOIN trips t ON t.trip_date >= x.d AND t.trip_date <= v_today
    LEFT JOIN vehicles v ON v.id = t.vehicle_id
    WHERE (v_unit IS NULL OR v.unit_id = v_unit) AND (v.is_active = true OR t.id IS NOT NULL)
    GROUP BY x.p;
END;
$function$;

-- 2. График
CREATE OR REPLACE FUNCTION public.fuel_stats_series(p_gran text, p_from date, p_to date, p_unit uuid DEFAULT NULL::uuid)
RETURNS TABLE(bucket date, diesel_used numeric, petrol_used numeric, trips bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_unit UUID := stats_scope(p_unit);
BEGIN
    IF p_gran NOT IN ('day', 'week', 'month', 'year') THEN RAISE EXCEPTION 'Недопустимая группировка'; END IF;
    RETURN QUERY
    SELECT g::date, 
           COALESCE(SUM(CASE WHEN v.fuel_type = 'ДТ' THEN t.fuel_used ELSE 0 END), 0)::numeric,
           COALESCE(SUM(CASE WHEN v.fuel_type != 'ДТ' THEN t.fuel_used ELSE 0 END), 0)::numeric,
           COUNT(t.id)
    FROM generate_series(date_trunc(p_gran, p_from)::date, date_trunc(p_gran, p_to)::date, ('1 ' || p_gran)::interval) g
    LEFT JOIN trips t ON date_trunc(p_gran, t.trip_date)::date = g::date AND t.trip_date BETWEEN p_from AND p_to
    LEFT JOIN vehicles v ON v.id = t.vehicle_id
    WHERE (v_unit IS NULL OR v.unit_id = v_unit) AND (v.is_active = true OR t.id IS NOT NULL)
    GROUP BY g ORDER BY g;
END;
$function$;

-- 3. Разбивка по подразделениям / машинам
CREATE OR REPLACE FUNCTION public.fuel_stats_breakdown(p_from date, p_to date, p_unit uuid DEFAULT NULL::uuid)
RETURNS TABLE(id uuid, label text, sublabel text, diesel_used numeric, petrol_used numeric, diesel_filled numeric, petrol_filled numeric, trips bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_unit UUID := stats_scope(p_unit);
BEGIN
    IF v_unit IS NULL THEN
        RETURN QUERY
        SELECT u.id, u.name, NULL::text, 
               COALESCE(SUM(CASE WHEN v.fuel_type = 'ДТ' THEN t.fuel_used ELSE 0 END), 0)::numeric,
               COALESCE(SUM(CASE WHEN v.fuel_type != 'ДТ' THEN t.fuel_used ELSE 0 END), 0)::numeric,
               COALESCE(SUM(CASE WHEN v.fuel_type = 'ДТ' THEN t.fuel_filled ELSE 0 END), 0)::numeric,
               COALESCE(SUM(CASE WHEN v.fuel_type != 'ДТ' THEN t.fuel_filled ELSE 0 END), 0)::numeric,
               COUNT(t.id)
        FROM units u 
        JOIN vehicles v ON v.unit_id = u.id AND v.is_active = true
        LEFT JOIN trips t ON t.vehicle_id = v.id AND t.trip_date BETWEEN p_from AND p_to
        GROUP BY u.id, u.name ORDER BY 4 DESC, 2;
    ELSE
        RETURN QUERY
        SELECT v.id, v.plate, v.brand, 
               COALESCE(SUM(CASE WHEN v.fuel_type = 'ДТ' THEN t.fuel_used ELSE 0 END), 0)::numeric,
               COALESCE(SUM(CASE WHEN v.fuel_type != 'ДТ' THEN t.fuel_used ELSE 0 END), 0)::numeric,
               COALESCE(SUM(CASE WHEN v.fuel_type = 'ДТ' THEN t.fuel_filled ELSE 0 END), 0)::numeric,
               COALESCE(SUM(CASE WHEN v.fuel_type != 'ДТ' THEN t.fuel_filled ELSE 0 END), 0)::numeric,
               COUNT(t.id)
        FROM vehicles v 
        LEFT JOIN trips t ON t.vehicle_id = v.id AND t.trip_date BETWEEN p_from AND p_to
        WHERE v.unit_id = v_unit AND v.is_active = true
        GROUP BY v.id, v.plate, v.brand ORDER BY 4 DESC, 2;
    END IF;
END;
$function$;