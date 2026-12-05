-- ============================================================
-- Миграция:
-- 1) Доступ водителей (driver) к статистике своих подразделений
-- 2) Разделение данных графиков и таблиц сводки на дизель и бензин (без общего сложения)
-- 3) Поддержка точности до тысячных (NUMERIC(..., 3) и ROUND(..., 3))
-- ============================================================

-- 1. Доступ к статистике для ролей admin, upo_chief, chief, deputy и driver
CREATE OR REPLACE FUNCTION public.stats_scope(p_unit UUID)
RETURNS UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_role TEXT;
    v_unit UUID;
BEGIN
    SELECT p.role, p.unit_id INTO v_role, v_unit
    FROM users_profiles p
    WHERE p.id = auth.uid() AND p.is_active;

    IF v_role IN ('admin', 'upo_chief') THEN
        RETURN p_unit;
    END IF;
    IF v_role IN ('chief', 'deputy', 'driver') AND v_unit IS NOT NULL THEN
        RETURN v_unit;
    END IF;
    RAISE EXCEPTION 'Нет доступа к статистике топлива';
END;
$$;

CREATE OR REPLACE FUNCTION public.stats_scope_ids(p_unit_ids UUID[])
RETURNS UUID[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_role TEXT;
    v_unit UUID;
    v_allowed UUID[];
BEGIN
    SELECT p.role, p.unit_id INTO v_role, v_unit
    FROM users_profiles p
    WHERE p.id = auth.uid() AND p.is_active;

    IF v_role IN ('admin', 'upo_chief') THEN
        RETURN p_unit_ids;
    END IF;

    IF v_role IN ('chief', 'deputy', 'driver') THEN
        SELECT ARRAY(
            SELECT DISTINCT x FROM (
                SELECT v_unit AS x WHERE v_unit IS NOT NULL
                UNION
                SELECT a.unit_id FROM user_unit_access a WHERE a.user_id = auth.uid()
            ) s
        ) INTO v_allowed;

        IF p_unit_ids IS NULL THEN
            RETURN v_allowed;
        END IF;
        RETURN ARRAY(SELECT u FROM unnest(p_unit_ids) u WHERE u = ANY (v_allowed));
    END IF;

    RAISE EXCEPTION 'Нет доступа к статистике топлива';
END;
$$;

-- Нормализация типа топлива: ДТ / Бензин
CREATE OR REPLACE FUNCTION public.fuel_kind(p_fuel TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE
        WHEN UPPER(COALESCE(p_fuel, '')) LIKE '%ДТ%'
          OR UPPER(COALESCE(p_fuel, '')) LIKE '%DT%'
          OR UPPER(COALESCE(p_fuel, '')) LIKE '%ДИЗ%' THEN 'diesel'
        WHEN UPPER(COALESCE(p_fuel, '')) LIKE 'А%'
          OR UPPER(COALESCE(p_fuel, '')) LIKE 'A%'
          OR UPPER(COALESCE(p_fuel, '')) LIKE '%БЕНЗ%' THEN 'petrol'
        ELSE 'other'
    END
$$;

-- 2. RPC-функции статистики с раздельными суммами ДТ и Бензина
DROP FUNCTION IF EXISTS public.fuel_stats_series(TEXT, DATE, DATE, UUID[]);
CREATE OR REPLACE FUNCTION public.fuel_stats_series(
    p_gran TEXT,
    p_from DATE,
    p_to DATE,
    p_unit_ids UUID[] DEFAULT NULL
)
RETURNS TABLE (
    bucket DATE,
    diesel_used NUMERIC,
    petrol_used NUMERIC,
    diesel_filled NUMERIC,
    petrol_filled NUMERIC,
    trips BIGINT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
    v_ids UUID[] := stats_scope_ids(p_unit_ids);
BEGIN
    IF p_gran NOT IN ('day', 'week', 'month', 'year') THEN
        RAISE EXCEPTION 'Недопустимая группировка';
    END IF;

    RETURN QUERY
    SELECT
        g::date AS bucket,
        COALESCE(SUM(CASE WHEN fuel_kind(tv.fuel_type) = 'diesel' THEN tv.fuel_used ELSE 0 END), 0)::numeric AS diesel_used,
        COALESCE(SUM(CASE WHEN fuel_kind(tv.fuel_type) = 'petrol' THEN tv.fuel_used ELSE 0 END), 0)::numeric AS petrol_used,
        COALESCE(SUM(CASE WHEN fuel_kind(tv.fuel_type) = 'diesel' THEN tv.fuel_filled ELSE 0 END), 0)::numeric AS diesel_filled,
        COALESCE(SUM(CASE WHEN fuel_kind(tv.fuel_type) = 'petrol' THEN tv.fuel_filled ELSE 0 END), 0)::numeric AS petrol_filled,
        COUNT(tv.id) AS trips
    FROM generate_series(
        date_trunc(p_gran, p_from)::date,
        date_trunc(p_gran, p_to)::date,
        ('1 ' || p_gran)::interval
    ) g
    LEFT JOIN (
        SELECT t.id, t.trip_date, t.fuel_used, t.fuel_filled, v.fuel_type
        FROM trips t
        JOIN vehicles v ON v.id = t.vehicle_id
        WHERE t.trip_date BETWEEN p_from AND p_to
          AND (v_ids IS NULL OR v.unit_id = ANY (v_ids))
    ) tv ON date_trunc(p_gran, tv.trip_date)::date = g::date
    GROUP BY g
    ORDER BY g;
END;
$$;

DROP FUNCTION IF EXISTS public.fuel_stats_breakdown(DATE, DATE, UUID[]);
CREATE OR REPLACE FUNCTION public.fuel_stats_breakdown(
    p_from DATE,
    p_to DATE,
    p_unit_ids UUID[] DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    label TEXT,
    sublabel TEXT,
    diesel_used NUMERIC,
    petrol_used NUMERIC,
    diesel_filled NUMERIC,
    petrol_filled NUMERIC,
    trips BIGINT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
    v_ids UUID[] := stats_scope_ids(p_unit_ids);
    v_by_unit BOOLEAN := (v_ids IS NULL OR COALESCE(array_length(v_ids, 1), 0) > 1);
BEGIN
    IF v_by_unit THEN
        RETURN QUERY
        SELECT
            u.id,
            u.name AS label,
            NULL::text AS sublabel,
            COALESCE(SUM(CASE WHEN fuel_kind(v.fuel_type) = 'diesel' THEN t.fuel_used ELSE 0 END), 0)::numeric AS diesel_used,
            COALESCE(SUM(CASE WHEN fuel_kind(v.fuel_type) = 'petrol' THEN t.fuel_used ELSE 0 END), 0)::numeric AS petrol_used,
            COALESCE(SUM(CASE WHEN fuel_kind(v.fuel_type) = 'diesel' THEN t.fuel_filled ELSE 0 END), 0)::numeric AS diesel_filled,
            COALESCE(SUM(CASE WHEN fuel_kind(v.fuel_type) = 'petrol' THEN t.fuel_filled ELSE 0 END), 0)::numeric AS petrol_filled,
            COUNT(t.id) AS trips
        FROM units u
        LEFT JOIN vehicles v ON v.unit_id = u.id
        LEFT JOIN trips t ON t.vehicle_id = v.id AND t.trip_date BETWEEN p_from AND p_to
        WHERE u.is_active = TRUE
          AND (v_ids IS NULL OR u.id = ANY (v_ids))
        GROUP BY u.id, u.name
        ORDER BY COALESCE(SUM(t.fuel_used), 0) DESC, u.name;
    ELSE
        RETURN QUERY
        SELECT
            v.id,
            v.plate AS label,
            v.brand AS sublabel,
            COALESCE(SUM(CASE WHEN fuel_kind(v.fuel_type) = 'diesel' THEN t.fuel_used ELSE 0 END), 0)::numeric AS diesel_used,
            COALESCE(SUM(CASE WHEN fuel_kind(v.fuel_type) = 'petrol' THEN t.fuel_used ELSE 0 END), 0)::numeric AS petrol_used,
            COALESCE(SUM(CASE WHEN fuel_kind(v.fuel_type) = 'diesel' THEN t.fuel_filled ELSE 0 END), 0)::numeric AS diesel_filled,
            COALESCE(SUM(CASE WHEN fuel_kind(v.fuel_type) = 'petrol' THEN t.fuel_filled ELSE 0 END), 0)::numeric AS petrol_filled,
            COUNT(t.id) AS trips
        FROM vehicles v
        LEFT JOIN trips t ON t.vehicle_id = v.id AND t.trip_date BETWEEN p_from AND p_to
        WHERE v.is_active = TRUE
          AND (v_ids IS NOT NULL AND v.unit_id = ANY (v_ids))
        GROUP BY v.id, v.plate, v.brand
        ORDER BY COALESCE(SUM(t.fuel_used), 0) DESC, v.plate;
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION
    public.fuel_stats_series(TEXT, DATE, DATE, UUID[]),
    public.fuel_stats_breakdown(DATE, DATE, UUID[])
TO authenticated;

-- 3. Расширение числовых колонок до тысячных (3 знака после запятой)
DROP VIEW IF EXISTS public.v_trips_detailed;

ALTER TABLE public.vehicles
    ALTER COLUMN tank_capacity TYPE NUMERIC(10,3),
    ALTER COLUMN initial_fuel TYPE NUMERIC(10,3),
    ALTER COLUMN odometer_start TYPE NUMERIC(12,3);

ALTER TABLE public.vehicle_monthly_balances
    ALTER COLUMN opening_fuel TYPE NUMERIC(10,3),
    ALTER COLUMN opening_odometer TYPE NUMERIC(12,3);

ALTER TABLE public.trips
    ALTER COLUMN fuel_filled TYPE NUMERIC(10,3),
    ALTER COLUMN fuel_used TYPE NUMERIC(10,3),
    ALTER COLUMN fuel_left TYPE NUMERIC(10,3),
    ALTER COLUMN fuel_left_calculated TYPE NUMERIC(10,3),
    ALTER COLUMN fuel_start TYPE NUMERIC(10,3),
    ALTER COLUMN pump_min TYPE NUMERIC(10,3),
    ALTER COLUMN no_pump_min TYPE NUMERIC(10,3),
    ALTER COLUMN shift_duty_min TYPE NUMERIC(10,3),
    ALTER COLUMN odometer TYPE NUMERIC(12,3),
    ALTER COLUMN odometer_start TYPE NUMERIC(12,3);

-- Безопасное расширение city_km, highway_km и distance (с учётом GENERATED ALWAYS AS)
DO $$
DECLARE
    v_is_gen TEXT;
BEGIN
    SELECT is_generated INTO v_is_gen
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'distance';

    IF v_is_gen = 'ALWAYS' THEN
        ALTER TABLE public.trips DROP COLUMN distance;
        ALTER TABLE public.trips
            ALTER COLUMN city_km TYPE NUMERIC(10,3),
            ALTER COLUMN highway_km TYPE NUMERIC(10,3);
        ALTER TABLE public.trips
            ADD COLUMN distance NUMERIC(10,3) GENERATED ALWAYS AS (city_km + highway_km) STORED;
    ELSE
        ALTER TABLE public.trips
            ALTER COLUMN distance TYPE NUMERIC(10,3),
            ALTER COLUMN city_km TYPE NUMERIC(10,3),
            ALTER COLUMN highway_km TYPE NUMERIC(10,3);
    END IF;
END;
$$;

CREATE VIEW public.v_trips_detailed WITH (security_invoker = true) AS
SELECT t.*, v.brand, v.vehicle_type, v.plate, v.fuel_type, v.tank_capacity, v.unit_id,
       u.name AS unit_name, fo.order_number AS applied_order_number,
       fo.order_date AS applied_order_date, p.full_name AS created_by_name
FROM trips t
JOIN vehicles v ON v.id = t.vehicle_id
JOIN units u ON u.id = v.unit_id
LEFT JOIN fuel_orders fo ON fo.id = t.applied_order_id
LEFT JOIN users_profiles p ON p.id = t.created_by;

GRANT SELECT ON public.v_trips_detailed TO authenticated;

-- 4. Обновление триггера расчёта выезда для округления до тысячных (ROUND(..., 3))
CREATE OR REPLACE FUNCTION public.trg_trips_calculate_fuel()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_calc RECORD;
    v_prev NUMERIC;
    v_calc_left NUMERIC;
    v_capacity NUMERIC;
BEGIN
    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NOT NEW.fuel_used_manual) THEN
        SELECT * INTO v_calc FROM calculate_fuel_used(
            NEW.vehicle_id, NEW.trip_date, NEW.city_km, NEW.highway_km,
            NEW.pump_min, NEW.no_pump_min, NEW.shift_duty_min, NEW.season_override
        );
        NEW.fuel_used := v_calc.fuel_used;
        NEW.applied_order_id := v_calc.order_id;
        NEW.applied_season := v_calc.season;
        NEW.fuel_used_manual := FALSE;
        NEW.fuel_used_reason := NULL;
    ELSIF TG_OP = 'UPDATE' AND NEW.fuel_used_manual THEN
        IF NEW.fuel_used_reason IS NULL OR TRIM(NEW.fuel_used_reason) = '' THEN
            RAISE EXCEPTION 'При ручной корректировке расхода топлива обязательно указать причину';
        END IF;
        SELECT order_id, season INTO NEW.applied_order_id, NEW.applied_season
        FROM calculate_fuel_used(
            NEW.vehicle_id, NEW.trip_date, NEW.city_km, NEW.highway_km,
            NEW.pump_min, NEW.no_pump_min, NEW.shift_duty_min, NEW.season_override
        );
    END IF;

    IF NEW.fuel_start_manual THEN
        IF NEW.fuel_start IS NULL THEN
            RAISE EXCEPTION 'Укажите остаток топлива на начало';
        END IF;
        v_prev := NEW.fuel_start;
    ELSE
        v_prev := get_previous_fuel_left(
            NEW.vehicle_id, NEW.trip_date,
            CASE WHEN TG_OP = 'UPDATE' THEN NEW.id ELSE NULL END
        );
    END IF;
    NEW.fuel_start := ROUND(v_prev, 3);

    IF NEW.odometer_start IS NOT NULL AND NEW.odometer < NEW.odometer_start THEN
        RAISE EXCEPTION 'Показания спидометра на конец (%) меньше, чем на начало (%)', NEW.odometer, NEW.odometer_start;
    END IF;

    v_calc_left := ROUND(v_prev + COALESCE(NEW.fuel_filled, 0) - COALESCE(NEW.fuel_used, 0), 3);
    NEW.fuel_left_calculated := v_calc_left;

    IF NEW.fuel_left_manual THEN
        IF NEW.fuel_left IS NULL THEN
            RAISE EXCEPTION 'Укажите остаток в баке';
        END IF;
        NEW.fuel_left := ROUND(NEW.fuel_left, 3);
    ELSE
        NEW.fuel_left := v_calc_left;
    END IF;

    SELECT tank_capacity INTO v_capacity FROM vehicles WHERE id = NEW.vehicle_id;
    IF NEW.fuel_left < 0 THEN
        RAISE EXCEPTION 'Остаток топлива не может быть отрицательным (получено: %)', NEW.fuel_left;
    END IF;
    IF v_capacity IS NOT NULL AND NEW.fuel_left > v_capacity THEN
        RAISE EXCEPTION 'Остаток топлива (% л) превышает ёмкость бака (% л)', NEW.fuel_left, v_capacity;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;
