-- ============================================================
-- «Смена на сегодня»: предварительный список машин.
--
-- Новая функция bulk_shift_preview возвращает по каждой машине
-- те же проверки, что выполняет bulk_shift_duty перед вставкой:
--   * есть ли норма смены;
--   * закрыт ли месяц (is_period_closed);
--   * проставлена ли уже смена на эту дату;
--   * хватает ли топлива (тот же calculate_fuel_used и
--     get_previous_fuel_left, что и в триггере/самой вставке).
--
-- Логика расчёта нормы смены и проверки остатка не меняется —
-- функция только читает данные, ничего не записывает.
--
-- Применять после 20261221000002_bulk_shift_duty_skip_no_fuel.sql.
-- ============================================================

BEGIN;

DROP FUNCTION IF EXISTS public.bulk_shift_preview(UUID[], DATE);

CREATE FUNCTION public.bulk_shift_preview(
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
    v_result JSONB;
BEGIN
    IF v_uid IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.users_profiles p
        WHERE p.id = v_uid
          AND p.is_active
    ) THEN
        RAISE EXCEPTION 'Просматривать список смен могут только активные пользователи'
            USING ERRCODE = '42501';
    END IF;

    IF p_trip_date IS NULL THEN
        RAISE EXCEPTION 'Не указана дата смены'
            USING ERRCODE = '22004';
    END IF;

    WITH src AS (
        SELECT DISTINCT u.vid
        FROM unnest(COALESCE(p_vehicle_ids, ARRAY[]::UUID[])) AS u(vid)
        WHERE u.vid IS NOT NULL
    ),
    base AS (
        SELECT
            s.vid,
            v.shift_minutes,
            COALESCE(v.shift_minutes, 0) <= 0 AS no_norm,
            public.is_period_closed(v.unit_id, p_trip_date) AS month_closed,
            EXISTS (
                SELECT 1
                FROM public.trips t
                WHERE t.vehicle_id = s.vid
                  AND t.trip_date = p_trip_date
                  AND (
                      COALESCE(t.shift_duty_min, 0) > 0
                      OR t.work_description = 'Смена караула'
                      OR t.work_description LIKE 'Смена караула: %'
                  )
            ) AS has_shift
        FROM src s
        JOIN public.vehicles v
          ON v.id = s.vid
         AND v.is_active
        WHERE public.can_access_unit(v.unit_id)
    ),
    calc AS (
        SELECT
            b.vid,
            b.shift_minutes,
            b.no_norm,
            b.month_closed,
            b.has_shift,
            COALESCE(public.get_previous_fuel_left(b.vid, p_trip_date), 0) AS fuel_left,
            COALESCE((
                SELECT c.fuel_used
                FROM public.calculate_fuel_used(
                    b.vid, p_trip_date, 0, 0, 0, 0, b.shift_minutes, NULL::TEXT
                ) c
            ), 0) AS fuel_need
        FROM base b
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'vehicle_id', c.vid,
            'shift_minutes', c.shift_minutes,
            'no_norm', c.no_norm,
            'month_closed', c.month_closed,
            'has_shift', c.has_shift,
            'fuel_left', c.fuel_left,
            'fuel_need', c.fuel_need,
            'fuel_short', (c.fuel_left - c.fuel_need < 0),
            'can_create', (
                NOT c.no_norm
                AND NOT c.month_closed
                AND NOT c.has_shift
                AND (c.fuel_left - c.fuel_need) >= 0
            )
        )
        ORDER BY c.vid
    ), '[]'::jsonb)
    INTO v_result
    FROM calc c;

    RETURN v_result;
END $$;

REVOKE ALL ON FUNCTION public.bulk_shift_preview(UUID[], DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_shift_preview(UUID[], DATE) TO authenticated;

COMMIT;
