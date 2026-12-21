-- ============================================================
-- «Смена на сегодня»: машина без топлива больше не срывает
-- создание смен для остальных машин.
--
-- Причина ошибки «Остаток топлива не может быть отрицательным
-- (получено: -0.7000000)»: bulk_shift_duty вставлял смены для всех
-- машин одним вызовом. Если у машины в баке 0 л (нет остатка и
-- выездов в месяце), а норма смены > 0, триггер выезда поднимал
-- исключение и откатывал весь пакет — смены не создавались никому.
-- Например, МВД420 (СВПЧ-1, ДТ, смена 7 мин → 0,7 л).
--
-- Теперь перед вставкой проверяем, хватает ли остатка топлива на
-- расход смены (тот же calculate_fuel_used, что и в триггере).
-- Машины, которым топлива не хватает, пропускаются и считаются
-- в skipped_no_fuel. Вставка каждой машины обёрнута в отдельный
-- блок EXCEPTION, чтобы ошибка по одной машине не отменяла смены,
-- уже созданные для остальных (их количество — в skipped_error).
--
-- Применять после 20261221000001_fix_mvd421_odometer_chain.sql
-- (или после 20261219000002_bulk_shift_duty_all_users.sql и
-- 20261220000001_exact_fuel_left.sql).
-- ============================================================

BEGIN;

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
    v_prev_fuel NUMERIC;
    v_fuel_need NUMERIC;
    v_created INT := 0;
    v_skipped INT := 0;
    v_skipped_no_fuel INT := 0;
    v_skipped_error INT := 0;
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

        -- Хватает ли топлива на смену: тот же расчёт, что в триггере выезда.
        SELECT COALESCE(c.fuel_used, 0)
          INTO v_fuel_need
        FROM public.calculate_fuel_used(
            v_vid, p_trip_date, 0, 0, 0, 0, v_shift_min, NULL::TEXT
        ) c;
        v_fuel_need := COALESCE(v_fuel_need, 0);

        v_prev_fuel := COALESCE(public.get_previous_fuel_left(v_vid, p_trip_date), 0);

        IF v_prev_fuel - v_fuel_need < 0 THEN
            v_skipped := v_skipped + 1;
            v_skipped_no_fuel := v_skipped_no_fuel + 1;
            CONTINUE;
        END IF;

        v_odo := public.get_previous_odometer(v_vid, p_trip_date);

        BEGIN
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
        EXCEPTION WHEN OTHERS THEN
            -- Ошибка по одной машине (остаток, спидометр, ёмкость бака и т.п.)
            -- не отменяет смены, созданные для остальных машин.
            v_skipped := v_skipped + 1;
            v_skipped_error := v_skipped_error + 1;
        END;
    END LOOP;

    RETURN jsonb_build_object(
        'created', v_created,
        'skipped', v_skipped,
        'skipped_no_fuel', v_skipped_no_fuel,
        'skipped_error', v_skipped_error
    );
END $$;

REVOKE ALL ON FUNCTION public.bulk_shift_duty(UUID[], DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_shift_duty(UUID[], DATE) TO authenticated;

COMMIT;
