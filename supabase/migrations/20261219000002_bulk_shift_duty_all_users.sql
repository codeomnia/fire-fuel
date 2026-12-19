-- ============================================================
-- Кнопка «Смена на сегодня» доступна всем активным пользователям.
--
-- Меняет проверку роли из 20261219000001_bulk_shift_duty_hardening.sql:
-- вместо списка ролей (admin / upo_chief / chief / deputy) достаточно
-- активного профиля. Доступ к технике по-прежнему ограничен
-- can_access_unit(unit_id) для каждого vehicle_id.
--
-- Применять после 20261219000001_bulk_shift_duty_hardening.sql
-- (если она уже применена — достаточно только этого файла).
-- ============================================================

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
    IF v_uid IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.users_profiles p
        WHERE p.id = v_uid
          AND p.is_active
    ) THEN
        RAISE EXCEPTION 'Создавать смены караула могут только активные пользователи'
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
