-- ============================================================
-- Усиление RPC: «Смена на сегодня» (bulk_shift_duty) и пересчёт выездов.
--
-- Что исправлено:
--   * проверка роли требует активный профиль (NULL от auth_user_role()
--     больше не проходит проверку NOT IN);
--   * bulk_shift_duty учитывает доступ к подразделению машины
--     (can_access_unit), чтобы нельзя было передать чужой vehicle_id;
--   * дубли смен ловятся и по shift_duty_min > 0, и по описанию
--     «Смена караула...» (включая «Смена караула: место»);
--   * одинаковые vehicle_id в массиве обрабатываются один раз,
--     порядок стабилен, на пару (машина, дата) берётся advisory-lock
--     от одновременных двойных нажатий;
--   * INSERT больше не передаёт distance (колонка может быть
--     GENERATED ALWAYS AS (city_km + highway_km));
--   * EXECUTE отозван у PUBLIC и anon, оставлен только authenticated.
--
-- Применять после 20261216000001_shift_duty_default_no_pump.sql.
-- ============================================================

-- ---------- 1. Смена караула для нескольких машин ----------
DROP FUNCTION IF EXISTS public.bulk_shift_duty(UUID[], DATE);
CREATE FUNCTION public.bulk_shift_duty(
    p_vehicle_ids UUID[],
    p_trip_date DATE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_vid UUID;
    v_unit_id UUID;
    v_shift_min NUMERIC;
    v_odo NUMERIC;
    v_created INT := 0;
    v_skipped INT := 0;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.users_profiles p
        WHERE p.id = v_uid
          AND p.is_active
          AND p.role IN ('admin', 'upo_chief', 'chief', 'deputy')
    ) THEN
        RAISE EXCEPTION 'Смены караула создают admin, upo_chief, chief и deputy'
            USING ERRCODE = '42501';
    END IF;

    IF p_trip_date IS NULL THEN
        RAISE EXCEPTION 'Не указана дата смены'
            USING ERRCODE = '22004';
    END IF;

    FOR v_vid IN
        SELECT DISTINCT u.vid
        FROM unnest(COALESCE(p_vehicle_ids, ARRAY[]::UUID[])) AS u(vid)
        WHERE u.vid IS NOT NULL
        ORDER BY u.vid
    LOOP
        SELECT v.unit_id, v.shift_minutes
          INTO v_unit_id, v_shift_min
        FROM public.vehicles v
        WHERE v.id = v_vid
          AND v.is_active;

        IF NOT FOUND
           OR COALESCE(v_shift_min, 0) <= 0
           OR NOT public.can_access_unit(v_unit_id) THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        IF public.is_period_closed(v_unit_id, p_trip_date) THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        -- Сериализуем одновременные вызовы для одной машины и даты.
        PERFORM pg_advisory_xact_lock(hashtext(v_vid::text), hashtext(p_trip_date::text));

        IF EXISTS (
            SELECT 1
            FROM public.trips t
            WHERE t.vehicle_id = v_vid
              AND t.trip_date = p_trip_date
              AND (
                  COALESCE(t.shift_duty_min, 0) > 0
                  OR t.work_description = 'Смена караула'
                  OR t.work_description LIKE 'Смена караула: %'
              )
        ) THEN
            v_skipped := v_skipped + 1;
            CONTINUE;
        END IF;

        v_odo := public.get_previous_odometer(v_vid, p_trip_date);

        INSERT INTO public.trips (
            vehicle_id, trip_date, work_description,
            city_km, highway_km,
            pump_min, no_pump_min, shift_duty_min,
            odometer, odometer_start, fuel_filled,
            created_by
        ) VALUES (
            v_vid, p_trip_date, 'Смена караула',
            0, 0,
            0, 0, v_shift_min,
            COALESCE(v_odo, 0), COALESCE(v_odo, 0), 0,
            v_uid
        );
        v_created := v_created + 1;
    END LOOP;

    RETURN jsonb_build_object('created', v_created, 'skipped', v_skipped);
END $$;

REVOKE ALL ON FUNCTION public.bulk_shift_duty(UUID[], DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_shift_duty(UUID[], DATE) TO authenticated;

-- ---------- 2. Пересчёт выездов одной машины ----------
DROP FUNCTION IF EXISTS public.recalculate_trips_for_vehicle(UUID, DATE);
CREATE FUNCTION public.recalculate_trips_for_vehicle(
    p_vehicle_id UUID,
    p_from_date DATE
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_count INT;
    v_unit_id UUID;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.users_profiles p
        WHERE p.id = auth.uid()
          AND p.is_active
          AND p.role IN ('admin', 'upo_chief', 'chief', 'deputy')
    ) THEN
        RAISE EXCEPTION 'Пересчёт выполняют admin, upo_chief, chief и deputy'
            USING ERRCODE = '42501';
    END IF;

    IF p_from_date IS NULL THEN
        RAISE EXCEPTION 'Не указана дата начала пересчёта'
            USING ERRCODE = '22004';
    END IF;

    SELECT v.unit_id INTO v_unit_id
    FROM public.vehicles v
    WHERE v.id = p_vehicle_id;

    IF NOT public.can_access_unit(v_unit_id) THEN
        RAISE EXCEPTION 'Нет доступа к технике этого подразделения'
            USING ERRCODE = '42501';
    END IF;

    SELECT count(*) INTO v_count
    FROM public.trips
    WHERE vehicle_id = p_vehicle_id
      AND trip_date >= p_from_date;

    PERFORM public.recalculate_vehicle_trips_from(p_vehicle_id, p_from_date);
    RETURN v_count;
END $$;

REVOKE ALL ON FUNCTION public.recalculate_trips_for_vehicle(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalculate_trips_for_vehicle(UUID, DATE) TO authenticated;

-- ---------- 3. Пересчёт выездов всех машин ----------
DROP FUNCTION IF EXISTS public.recalculate_all_trips();
CREATE FUNCTION public.recalculate_all_trips()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    r RECORD;
    v_trips INT := 0;
    v_vehicles INT := 0;
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM public.users_profiles p
        WHERE p.id = auth.uid()
          AND p.is_active
          AND p.role IN ('admin', 'upo_chief')
    ) THEN
        RAISE EXCEPTION 'Полный пересчёт выполняют только admin и upo_chief'
            USING ERRCODE = '42501';
    END IF;

    FOR r IN SELECT id FROM public.vehicles WHERE is_active ORDER BY plate
    LOOP
        SELECT count(*) INTO v_trips
        FROM public.trips
        WHERE vehicle_id = r.id;
        PERFORM public.recalculate_vehicle_trips_from(r.id, DATE '2026-01-01');
        v_vehicles := v_vehicles + 1;
    END LOOP;

    RETURN jsonb_build_object('vehicles_count', v_vehicles, 'trips_count', v_trips);
END $$;

REVOKE ALL ON FUNCTION public.recalculate_all_trips() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalculate_all_trips() TO authenticated;
