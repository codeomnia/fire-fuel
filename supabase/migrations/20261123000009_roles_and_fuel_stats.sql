-- ============================================================
-- Миграция 009: роли «начальник УПО» и «заместитель» + статистика топлива
-- upo_chief и admin видят всё; chief (начальник части) и deputy (заместитель) — только своё подразделение
-- ============================================================
ALTER TABLE users_profiles DROP CONSTRAINT IF EXISTS users_profiles_role_check;
ALTER TABLE users_profiles ADD CONSTRAINT users_profiles_role_check
    CHECK (role IN ('admin', 'upo_chief', 'chief', 'deputy', 'driver'));

-- Область видимости: NULL = все подразделения, иначе id подразделения. Остальным роллям доступа нет.
CREATE OR REPLACE FUNCTION stats_scope(p_unit UUID) RETURNS UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_role TEXT; v_unit UUID;
BEGIN
    SELECT p.role, p.unit_id INTO v_role, v_unit FROM users_profiles p WHERE p.id = auth.uid() AND p.is_active;
    IF v_role IN ('admin', 'upo_chief') THEN RETURN p_unit; END IF;
    IF v_role IN ('chief', 'deputy') AND v_unit IS NOT NULL THEN RETURN v_unit; END IF;
    RAISE EXCEPTION 'Нет доступа к статистике топлива';
END;
$$;

CREATE OR REPLACE FUNCTION fuel_stats_summary(p_unit UUID DEFAULT NULL)
RETURNS TABLE (period TEXT, filled NUMERIC, used NUMERIC, trips BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE v_unit UUID := stats_scope(p_unit); v_today DATE := (NOW() AT TIME ZONE 'Europe/Chisinau')::date;
BEGIN
    RETURN QUERY
    SELECT x.p, COALESCE(SUM(t.fuel_filled), 0)::numeric, COALESCE(SUM(t.fuel_used), 0)::numeric, COUNT(t.id)
    FROM (VALUES ('day', v_today), ('week', date_trunc('week', v_today)::date),
                 ('month', date_trunc('month', v_today)::date), ('year', date_trunc('year', v_today)::date)) AS x(p, d)
    LEFT JOIN trips t ON t.trip_date >= x.d AND t.trip_date <= v_today
         AND (v_unit IS NULL OR EXISTS (SELECT 1 FROM vehicles v WHERE v.id = t.vehicle_id AND v.unit_id = v_unit))
    GROUP BY x.p;
END;
$$;

CREATE OR REPLACE FUNCTION fuel_stats_series(p_gran TEXT, p_from DATE, p_to DATE, p_unit UUID DEFAULT NULL)
RETURNS TABLE (bucket DATE, filled NUMERIC, used NUMERIC, trips BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE v_unit UUID := stats_scope(p_unit);
BEGIN
    IF p_gran NOT IN ('day', 'week', 'month', 'year') THEN RAISE EXCEPTION 'Недопустимая группировка'; END IF;
    RETURN QUERY
    SELECT g::date, COALESCE(SUM(t.fuel_filled), 0)::numeric, COALESCE(SUM(t.fuel_used), 0)::numeric, COUNT(t.id)
    FROM generate_series(date_trunc(p_gran, p_from)::date, date_trunc(p_gran, p_to)::date, ('1 ' || p_gran)::interval) g
    LEFT JOIN trips t ON date_trunc(p_gran, t.trip_date)::date = g::date AND t.trip_date BETWEEN p_from AND p_to
         AND (v_unit IS NULL OR EXISTS (SELECT 1 FROM vehicles v WHERE v.id = t.vehicle_id AND v.unit_id = v_unit))
    GROUP BY g ORDER BY g;
END;
$$;

-- Разбивка за период: по подразделениям (если выбраны все) или по машинам подразделения
CREATE OR REPLACE FUNCTION fuel_stats_breakdown(p_from DATE, p_to DATE, p_unit UUID DEFAULT NULL)
RETURNS TABLE (id UUID, label TEXT, sublabel TEXT, filled NUMERIC, used NUMERIC, trips BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE v_unit UUID := stats_scope(p_unit);
BEGIN
    IF v_unit IS NULL THEN
        RETURN QUERY
        SELECT u.id, u.name, NULL::text, COALESCE(SUM(t.fuel_filled), 0)::numeric, COALESCE(SUM(t.fuel_used), 0)::numeric, COUNT(t.id)
        FROM units u JOIN vehicles v ON v.unit_id = u.id
        LEFT JOIN trips t ON t.vehicle_id = v.id AND t.trip_date BETWEEN p_from AND p_to
        GROUP BY u.id, u.name ORDER BY 5 DESC, 2;
    ELSE
        RETURN QUERY
        SELECT v.id, v.plate, v.brand, COALESCE(SUM(t.fuel_filled), 0)::numeric, COALESCE(SUM(t.fuel_used), 0)::numeric, COUNT(t.id)
        FROM vehicles v LEFT JOIN trips t ON t.vehicle_id = v.id AND t.trip_date BETWEEN p_from AND p_to
        WHERE v.unit_id = v_unit GROUP BY v.id, v.plate, v.brand ORDER BY 5 DESC, 2;
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION fuel_stats_summary(UUID), fuel_stats_series(TEXT, DATE, DATE, UUID),
    fuel_stats_breakdown(DATE, DATE, UUID) TO authenticated;
