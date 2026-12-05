-- ============================================================
-- Сводка: расход/заправка по бензину и дизелю, парк и остатки по машинам
-- Область видимости как на странице: админ и начальник УПО видят всё;
-- начальник и заместитель части видят свои подразделения (profile.unit_id + user_unit_access).
-- ============================================================

-- Таблица дополнительных доступов к подразделениям (в рабочей базе уже есть; здесь создаётся, только если её нет)
CREATE TABLE IF NOT EXISTS user_unit_access (
    user_id UUID NOT NULL,
    unit_id UUID NOT NULL,
    PRIMARY KEY (user_id, unit_id)
);

CREATE OR REPLACE FUNCTION fuel_kind(p_fuel TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE
        WHEN UPPER(COALESCE(p_fuel, '')) LIKE '%ДТ%' OR UPPER(COALESCE(p_fuel, '')) LIKE '%DT%' THEN 'diesel'
        WHEN UPPER(COALESCE(p_fuel, '')) LIKE 'А%' OR UPPER(COALESCE(p_fuel, '')) LIKE 'A%' THEN 'petrol'
        ELSE 'other' END
$$;

-- Допустимые подразделения: NULL = все; иначе массив id (пустой массив = ничего). Остальным ролям доступа нет.
CREATE OR REPLACE FUNCTION stats_scope_ids(p_unit_ids UUID[]) RETURNS UUID[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_role TEXT; v_unit UUID; v_allowed UUID[];
BEGIN
    SELECT p.role, p.unit_id INTO v_role, v_unit FROM users_profiles p WHERE p.id = auth.uid() AND p.is_active;
    IF v_role IN ('admin', 'upo_chief') THEN RETURN p_unit_ids; END IF;
    IF v_role IN ('chief', 'deputy') THEN
        SELECT ARRAY(SELECT DISTINCT x FROM (
            SELECT v_unit AS x WHERE v_unit IS NOT NULL
            UNION SELECT a.unit_id FROM user_unit_access a WHERE a.user_id = auth.uid()) s) INTO v_allowed;
        IF p_unit_ids IS NULL THEN RETURN v_allowed; END IF;
        RETURN ARRAY(SELECT u FROM unnest(p_unit_ids) u WHERE u = ANY (v_allowed));
    END IF;
    RAISE EXCEPTION 'Нет доступа к статистике топлива';
END;
$$;

-- Остаток в баке на конец дня p_to (служебная, пользователям напрямую недоступна)
CREATE OR REPLACE FUNCTION vehicle_fuel_left(p_vehicle UUID, p_to DATE) RETURNS NUMERIC
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT COALESCE(
        (SELECT t.fuel_left FROM trips t WHERE t.vehicle_id = p_vehicle AND t.trip_date <= p_to
         ORDER BY t.trip_date DESC, t.created_at DESC LIMIT 1),
        (SELECT v.initial_fuel FROM vehicles v WHERE v.id = p_vehicle), 0)
$$;
REVOKE EXECUTE ON FUNCTION vehicle_fuel_left(UUID, DATE) FROM PUBLIC, anon, authenticated;

-- 1) Расход и заправка за период отдельно по бензину и дизелю (всегда две строки)
CREATE OR REPLACE FUNCTION fuel_stats_by_fuel(p_from DATE, p_to DATE, p_unit_ids UUID[] DEFAULT NULL)
RETURNS TABLE (kind TEXT, filled NUMERIC, used NUMERIC)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE v_ids UUID[] := stats_scope_ids(p_unit_ids);
BEGIN
    RETURN QUERY
    SELECT k.kind,
           COALESCE(SUM(t.fuel_filled), 0)::numeric,
           COALESCE(SUM(t.fuel_used), 0)::numeric
    FROM (VALUES ('diesel'), ('petrol')) AS k(kind)
    LEFT JOIN vehicles v ON fuel_kind(v.fuel_type) = k.kind AND (v_ids IS NULL OR v.unit_id = ANY (v_ids))
    LEFT JOIN trips t ON t.vehicle_id = v.id AND t.trip_date BETWEEN p_from AND p_to
    GROUP BY k.kind ORDER BY k.kind DESC;
END;
$$;

-- 2) Все машины области видимости: подразделение, номер, топливо, ёмкость, признак эксплуатации и текущий остаток
CREATE OR REPLACE FUNCTION fuel_stats_vehicles(p_unit_ids UUID[] DEFAULT NULL, p_to DATE DEFAULT NULL)
RETURNS TABLE (vehicle_id UUID, unit_id UUID, unit_name TEXT, plate TEXT, brand TEXT, fuel_type TEXT,
               tank_capacity NUMERIC, is_active BOOLEAN, fuel_left NUMERIC)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE v_ids UUID[] := stats_scope_ids(p_unit_ids);
        v_to DATE := COALESCE(p_to, (NOW() AT TIME ZONE 'Europe/Chisinau')::date);
BEGIN
    RETURN QUERY
    SELECT v.id, v.unit_id, u.name, v.plate, v.brand, v.fuel_type, v.tank_capacity::numeric, v.is_active,
           vehicle_fuel_left(v.id, v_to)::numeric
    FROM vehicles v JOIN units u ON u.id = v.unit_id
    WHERE (v_ids IS NULL OR v.unit_id = ANY (v_ids))
    ORDER BY u.name, v.plate;
END;
$$;

GRANT EXECUTE ON FUNCTION fuel_stats_by_fuel(DATE, DATE, UUID[]), fuel_stats_vehicles(UUID[], DATE) TO authenticated;
