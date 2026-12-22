-- ============================================================
-- Месячный учёт: автоматическая контрольная точка 1-го числа,
-- расчётное / фактическое значение и отклонение.
--
-- Что делает миграция:
--   1) В vehicle_monthly_balances добавляет:
--        opening_fuel_calculated, opening_odometer_calculated —
--          расчётные значения на 1-е число (из предыдущего месяца);
--        opening_fuel_delta, opening_odometer_delta —
--          отклонение «фактическое − расчётное» (±), вычисляются автоматически;
--        fixed_at — когда контрольная точка зафиксирована.
--   2) Контрольная точка фиксируется автоматически в 00:00 1-го числа
--      по местному времени (Europe/Chisinau): pg_cron запускает функцию
--      фиксации каждый день в 21:00 и 22:00 UTC — это ровно полночь
--      по Кишинёву в летнее/зимнее время. Функция фиксирует только
--      наступивший месяц и ничего не делает повторно.
--   3) Ручной ввод — только корректировка: сохраняются и расчётное, и
--      фактическое значение, и отклонение. Цепочка выездов идёт от
--      фактического (opening_fuel / opening_odometer).
--   4) Триггер баланса всегда пересчитывает расчётные значения;
--      синхронизация будущих месяцев пересчитывает расчётные и
--      не-ручные фактические значения (ручные корректировки сохраняются).
--   5) RPC для приложения:
--        get_monthly_control_points(p_month, p_vehicle_ids)
--        get_unfixed_control_warnings(p_month)
--        ensure_monthly_control_points(p_month)  — запасная фиксация текущего месяца
--
-- Существующие данные не переписываются: ручные значения остаются
-- фактическими, расчётные дозаполняются. Закрытые месяцы не затрагиваются.
--
-- Применять после 20261222000001_bulk_shift_preview.sql.
-- Миграция идемпотентна: повторное применение не меняет результат.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Новые поля месячного учёта
-- ------------------------------------------------------------
ALTER TABLE public.vehicle_monthly_balances
    ADD COLUMN IF NOT EXISTS opening_fuel_calculated NUMERIC,
    ADD COLUMN IF NOT EXISTS opening_odometer_calculated NUMERIC(12,3),
    ADD COLUMN IF NOT EXISTS fixed_at TIMESTAMPTZ;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'vehicle_monthly_balances'
          AND column_name = 'opening_fuel_delta'
    ) THEN
        ALTER TABLE public.vehicle_monthly_balances
            ADD COLUMN opening_fuel_delta NUMERIC
            GENERATED ALWAYS AS (opening_fuel - opening_fuel_calculated) STORED;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'vehicle_monthly_balances'
          AND column_name = 'opening_odometer_delta'
    ) THEN
        ALTER TABLE public.vehicle_monthly_balances
            ADD COLUMN opening_odometer_delta NUMERIC
            GENERATED ALWAYS AS (opening_odometer - opening_odometer_calculated) STORED;
    END IF;
END $$;

-- ------------------------------------------------------------
-- 2. Расчёт контрольной точки на 1-е число месяца
--    (та же цепочка, что была в sync_vehicle_month_openings):
--      последний выезд предыдущего месяца →
--      контрольная точка предыдущего месяца →
--      последний выезд до предыдущего месяца →
--      начальные значения карточки машины.
--    Для первого месяца учёта, если в карточке не заполнен
--    odometer_start, берём начало спидометра первого выезда месяца.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_month_opening_calculated(
    p_vehicle_id UUID,
    p_month DATE
)
RETURNS TABLE (calc_fuel NUMERIC, calc_odometer NUMERIC)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_month DATE := date_trunc('month', p_month)::date;
    v_prev_month DATE := (date_trunc('month', p_month) - INTERVAL '1 month')::date;
    v_fuel NUMERIC;
    v_odo NUMERIC;
    v_odo_trip NUMERIC;
    v_has_source BOOLEAN := FALSE;
BEGIN
    IF p_vehicle_id IS NULL OR p_month IS NULL THEN
        RETURN QUERY SELECT 0::NUMERIC, 0::NUMERIC;
        RETURN;
    END IF;

    SELECT t.fuel_left, t.odometer
      INTO v_fuel, v_odo
    FROM public.trips t
    WHERE t.vehicle_id = p_vehicle_id
      AND t.trip_date >= v_prev_month
      AND t.trip_date < v_month
    ORDER BY t.trip_date DESC, t.created_at DESC, t.id DESC
    LIMIT 1;
    v_has_source := FOUND;

    IF NOT v_has_source THEN
        SELECT b.opening_fuel, b.opening_odometer
          INTO v_fuel, v_odo
        FROM public.vehicle_monthly_balances b
        WHERE b.vehicle_id = p_vehicle_id
          AND b.month_start = v_prev_month;
        v_has_source := FOUND;
    END IF;

    IF NOT v_has_source THEN
        SELECT t.fuel_left, t.odometer
          INTO v_fuel, v_odo
        FROM public.trips t
        WHERE t.vehicle_id = p_vehicle_id
          AND t.trip_date < v_prev_month
        ORDER BY t.trip_date DESC, t.created_at DESC, t.id DESC
        LIMIT 1;
        v_has_source := FOUND;
    END IF;

    IF NOT v_has_source THEN
        SELECT v.initial_fuel, v.odometer_start
          INTO v_fuel, v_odo
        FROM public.vehicles v
        WHERE v.id = p_vehicle_id;

        IF v_odo IS NULL OR v_odo = 0 THEN
            SELECT t.odometer_start
              INTO v_odo_trip
            FROM public.trips t
            WHERE t.vehicle_id = p_vehicle_id
              AND t.trip_date >= v_month
              AND t.trip_date < (v_month + INTERVAL '1 month')::date
              AND t.odometer_start > 0
            ORDER BY t.trip_date, t.created_at, t.id
            LIMIT 1;

            IF v_odo_trip IS NOT NULL THEN
                v_odo := v_odo_trip;
            END IF;
        END IF;
    END IF;

    RETURN QUERY SELECT COALESCE(v_fuel, 0), COALESCE(v_odo, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.get_month_opening_calculated(UUID, DATE) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 3. Триггер баланса: расчётные значения, фактические, fixed_at
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_vehicle_monthly_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_capacity NUMERIC;
    v_calc RECORD;
BEGIN
    SELECT * INTO v_calc
    FROM public.get_month_opening_calculated(NEW.vehicle_id, NEW.month_start);

    NEW.opening_fuel_calculated := COALESCE(v_calc.calc_fuel, 0);
    NEW.opening_odometer_calculated := COALESCE(v_calc.calc_odometer, 0);

    -- Без ручной корректировки фактические значения следуют за расчётом.
    IF NOT COALESCE(NEW.opening_fuel_manual, FALSE) THEN
        NEW.opening_fuel := NEW.opening_fuel_calculated;
    END IF;
    IF NOT COALESCE(NEW.opening_odometer_manual, FALSE) THEN
        NEW.opening_odometer := NEW.opening_odometer_calculated;
    END IF;

    IF NEW.opening_fuel IS NULL OR NEW.opening_fuel < 0 THEN
        RAISE EXCEPTION 'Начальный остаток топлива не может быть отрицательным';
    END IF;
    IF NEW.opening_odometer IS NULL OR NEW.opening_odometer < 0 THEN
        RAISE EXCEPTION 'Начальный спидометр не может быть отрицательным';
    END IF;

    IF NEW.fixed_at IS NULL THEN
        NEW.fixed_at := NOW();
    END IF;

    SELECT tank_capacity INTO v_capacity
    FROM public.vehicles
    WHERE id = NEW.vehicle_id;

    IF v_capacity IS NOT NULL AND NEW.opening_fuel > v_capacity THEN
        RAISE EXCEPTION 'Начальный остаток топлива (%.2f л) превышает ёмкость бака (%.2f л)',
            NEW.opening_fuel, v_capacity;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------
-- 4. Синхронизация будущих контрольных точек при изменении месяца
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_vehicle_month_openings(
    p_vehicle_id UUID,
    p_from_date DATE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    r RECORD;
    v_calc RECORD;
    v_unit UUID;
BEGIN
    IF p_vehicle_id IS NULL OR p_from_date IS NULL THEN
        RETURN;
    END IF;

    SELECT v.unit_id INTO v_unit FROM public.vehicles v WHERE v.id = p_vehicle_id;

    FOR r IN
        SELECT *
        FROM public.vehicle_monthly_balances
        WHERE vehicle_id = p_vehicle_id
          AND month_start > date_trunc('month', p_from_date)::date
        ORDER BY month_start
    LOOP
        -- Закрытые месяцы не трогаем.
        IF public.is_period_closed(v_unit, r.month_start) THEN
            CONTINUE;
        END IF;

        SELECT * INTO v_calc
        FROM public.get_month_opening_calculated(p_vehicle_id, r.month_start);

        UPDATE public.vehicle_monthly_balances b
           SET opening_fuel_calculated = v_calc.calc_fuel,
               opening_odometer_calculated = v_calc.calc_odometer,
               opening_fuel = CASE WHEN NOT b.opening_fuel_manual
                                   THEN v_calc.calc_fuel ELSE b.opening_fuel END,
               opening_odometer = CASE WHEN NOT b.opening_odometer_manual
                                       THEN v_calc.calc_odometer ELSE b.opening_odometer END,
               fixed_at = COALESCE(b.fixed_at, NOW()),
               updated_at = NOW()
         WHERE b.id = r.id
           AND (b.opening_fuel_calculated IS DISTINCT FROM v_calc.calc_fuel
             OR b.opening_odometer_calculated IS DISTINCT FROM v_calc.calc_odometer
             OR (NOT b.opening_fuel_manual AND b.opening_fuel IS DISTINCT FROM v_calc.calc_fuel)
             OR (NOT b.opening_odometer_manual AND b.opening_odometer IS DISTINCT FROM v_calc.calc_odometer)
             OR b.fixed_at IS NULL);

        IF FOUND THEN
            PERFORM public.recalculate_vehicle_trips_from(p_vehicle_id, r.month_start);
        END IF;
    END LOOP;
END;
$$;

-- ------------------------------------------------------------
-- 5. Фиксация контрольной точки одной машины за месяц.
--    Автоматически только для наступивших (по Кишинёву) месяцев,
--    не для закрытых периодов.
--    Ручные фактические значения сохраняются, расчётные обновляются.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fix_vehicle_month_control_point(
    p_vehicle_id UUID,
    p_month DATE
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_today DATE := (NOW() AT TIME ZONE 'Europe/Chisinau')::date;
    v_month DATE := date_trunc('month', p_month)::date;
    v_current_month DATE := date_trunc('month', (NOW() AT TIME ZONE 'Europe/Chisinau')::date)::date;
    v_unit UUID;
    v_calc RECORD;
    v_rows INTEGER := 0;
BEGIN
    IF p_vehicle_id IS NULL OR p_month IS NULL THEN
        RETURN FALSE;
    END IF;
    IF v_month > v_current_month THEN
        RETURN FALSE;
    END IF;

    SELECT v.unit_id INTO v_unit FROM public.vehicles v WHERE v.id = p_vehicle_id;
    IF v_unit IS NOT NULL AND public.is_period_closed(v_unit, v_month) THEN
        RETURN FALSE;
    END IF;

    SELECT * INTO v_calc
    FROM public.get_month_opening_calculated(p_vehicle_id, v_month);

    IF NOT EXISTS (
        SELECT 1 FROM public.vehicle_monthly_balances b
        WHERE b.vehicle_id = p_vehicle_id
          AND b.month_start = v_month
    ) THEN
        INSERT INTO public.vehicle_monthly_balances
            (vehicle_id, month_start, opening_fuel, opening_odometer,
             opening_fuel_calculated, opening_odometer_calculated, fixed_at)
        VALUES
            (p_vehicle_id, v_month, v_calc.calc_fuel, v_calc.calc_odometer,
             v_calc.calc_fuel, v_calc.calc_odometer, NOW())
        ON CONFLICT (vehicle_id, month_start) DO NOTHING;
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows > 0 THEN
            RETURN TRUE;
        END IF;
    END IF;

    UPDATE public.vehicle_monthly_balances b
       SET opening_fuel_calculated = v_calc.calc_fuel,
           opening_odometer_calculated = v_calc.calc_odometer,
           opening_fuel = CASE WHEN b.opening_fuel_manual
                               THEN b.opening_fuel ELSE v_calc.calc_fuel END,
           opening_odometer = CASE WHEN b.opening_odometer_manual
                                   THEN b.opening_odometer ELSE v_calc.calc_odometer END,
           fixed_at = COALESCE(b.fixed_at, NOW()),
           updated_at = NOW()
     WHERE b.vehicle_id = p_vehicle_id
       AND b.month_start = v_month
       AND (b.opening_fuel_calculated IS DISTINCT FROM v_calc.calc_fuel
         OR b.opening_odometer_calculated IS DISTINCT FROM v_calc.calc_odometer
         OR (NOT b.opening_fuel_manual AND b.opening_fuel IS DISTINCT FROM v_calc.calc_fuel)
         OR (NOT b.opening_odometer_manual AND b.opening_odometer IS DISTINCT FROM v_calc.calc_odometer)
         OR b.fixed_at IS NULL);

    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.fix_vehicle_month_control_point(UUID, DATE) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 6. Плановая фиксация (pg_cron): все активные машины за месяц.
--    Вызывается каждый день в 21:00 и 22:00 UTC, но фактически
--    срабатывает только для наступившего месяца (по Кишинёву).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fix_monthly_control_points(
    p_month DATE DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_today DATE := (NOW() AT TIME ZONE 'Europe/Chisinau')::date;
    v_month DATE := date_trunc('month', COALESCE(p_month, (NOW() AT TIME ZONE 'Europe/Chisinau')::date))::date;
    v_current_month DATE := date_trunc('month', (NOW() AT TIME ZONE 'Europe/Chisinau')::date)::date;
    v_count INTEGER := 0;
    r RECORD;
BEGIN
    IF v_month > v_current_month THEN
        RETURN 0;
    END IF;

    -- Быстрый выход: у всех активных машин контрольная точка уже есть
    -- и зафиксирована (или скорректирована вручную).
    IF NOT EXISTS (
        SELECT 1
        FROM public.vehicles v
        WHERE v.is_active
          AND NOT public.is_period_closed(v.unit_id, v_month)
          AND NOT EXISTS (
              SELECT 1
              FROM public.vehicle_monthly_balances b
              WHERE b.vehicle_id = v.id
                AND b.month_start = v_month
                AND (b.fixed_at IS NOT NULL
                  OR b.opening_fuel_manual
                  OR b.opening_odometer_manual)
          )
    ) THEN
        RETURN 0;
    END IF;

    FOR r IN
        SELECT v.id
        FROM public.vehicles v
        WHERE (v.is_active
           OR EXISTS (
               SELECT 1 FROM public.vehicle_monthly_balances b
               WHERE b.vehicle_id = v.id AND b.month_start = v_month
           )
           OR EXISTS (
               SELECT 1 FROM public.trips t
               WHERE t.vehicle_id = v.id
                 AND t.trip_date >= v_month
                 AND t.trip_date < (v_month + INTERVAL '1 month')::date
           ))
          AND NOT public.is_period_closed(v.unit_id, v_month)
        ORDER BY v.plate, v.id
    LOOP
        IF public.fix_vehicle_month_control_point(r.id, v_month) THEN
            v_count := v_count + 1;
        END IF;
    END LOOP;

    RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.fix_monthly_control_points(DATE) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 7. RPC для приложения: запасная фиксация текущего месяца
--    (для активных пользователей в пределах доступных подразделений —
--    те же права, что у редактирования vehicle_monthly_balances).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_monthly_control_points(
    p_month DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_today DATE := (NOW() AT TIME ZONE 'Europe/Chisinau')::date;
    v_month DATE := date_trunc('month', COALESCE(p_month, (NOW() AT TIME ZONE 'Europe/Chisinau')::date))::date;
    v_current_month DATE := date_trunc('month', (NOW() AT TIME ZONE 'Europe/Chisinau')::date)::date;
    v_fixed INTEGER := 0;
    r RECORD;
BEGIN
    IF v_uid IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.users_profiles p
            WHERE p.id = v_uid AND p.is_active
        ) THEN
            RETURN jsonb_build_object('month', v_month, 'fixed', 0, 'skipped', true, 'reason', 'no_access');
        END IF;
    END IF;

    IF v_month <> v_current_month THEN
        RETURN jsonb_build_object('month', v_month, 'fixed', 0, 'skipped', true, 'reason', 'not_current');
    END IF;

    FOR r IN
        SELECT v.id
        FROM public.vehicles v
        WHERE (v_uid IS NULL OR public.can_access_unit(v.unit_id))
          AND (v.is_active
           OR EXISTS (
               SELECT 1 FROM public.vehicle_monthly_balances b
               WHERE b.vehicle_id = v.id AND b.month_start = v_month
           )
           OR EXISTS (
               SELECT 1 FROM public.trips t
               WHERE t.vehicle_id = v.id
                 AND t.trip_date >= v_month
                 AND t.trip_date < (v_month + INTERVAL '1 month')::date
           ))
          AND NOT public.is_period_closed(v.unit_id, v_month)
        ORDER BY v.plate, v.id
    LOOP
        IF public.fix_vehicle_month_control_point(r.id, v_month) THEN
            v_fixed := v_fixed + 1;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('month', v_month, 'fixed', v_fixed, 'skipped', false);
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_monthly_control_points(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_monthly_control_points(DATE) TO authenticated;

-- ------------------------------------------------------------
-- 8. RPC: контрольные точки месяца для страницы «Месячный учёт»
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_monthly_control_points(
    p_month DATE,
    p_vehicle_ids UUID[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_month DATE := date_trunc('month', COALESCE(p_month, (NOW() AT TIME ZONE 'Europe/Chisinau')::date))::date;
    v_end DATE := (date_trunc('month', COALESCE(p_month, (NOW() AT TIME ZONE 'Europe/Chisinau')::date)) + INTERVAL '1 month')::date;
    v_result JSONB;
BEGIN
    IF v_uid IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.users_profiles p
        WHERE p.id = v_uid AND p.is_active
    ) THEN
        RETURN '[]'::jsonb;
    END IF;

    WITH base AS (
        SELECT v.id AS vehicle_id, v.plate
        FROM public.vehicles v
        WHERE public.can_access_unit(v.unit_id)
          AND v.is_active
          AND (p_vehicle_ids IS NULL OR v.id = ANY(p_vehicle_ids))
    ),
    info AS (
        SELECT
            base.vehicle_id,
            base.plate,
            b.id AS balance_id,
            b.month_start,
            b.opening_fuel,
            b.opening_odometer,
            b.opening_fuel_manual,
            b.opening_odometer_manual,
            b.opening_fuel_calculated,
            b.opening_odometer_calculated,
            b.fixed_at,
            b.notes,
            c.calc_fuel,
            c.calc_odometer,
            tr.trips_count,
            tr.closing_fuel,
            tr.closing_odometer,
            tr.last_trip_date
        FROM base
        LEFT JOIN LATERAL (
            SELECT b2.*
            FROM public.vehicle_monthly_balances b2
            WHERE b2.vehicle_id = base.vehicle_id
              AND b2.month_start = v_month
            LIMIT 1
        ) b ON TRUE
        CROSS JOIN LATERAL public.get_month_opening_calculated(base.vehicle_id, v_month) c
        LEFT JOIN LATERAL (
            SELECT
                count(*)::INTEGER AS trips_count,
                (
                    SELECT t2.fuel_left
                    FROM public.trips t2
                    WHERE t2.vehicle_id = base.vehicle_id
                      AND t2.trip_date >= v_month
                      AND t2.trip_date < v_end
                    ORDER BY t2.trip_date DESC, t2.created_at DESC, t2.id DESC
                    LIMIT 1
                ) AS closing_fuel,
                (
                    SELECT t2.odometer
                    FROM public.trips t2
                    WHERE t2.vehicle_id = base.vehicle_id
                      AND t2.trip_date >= v_month
                      AND t2.trip_date < v_end
                    ORDER BY t2.trip_date DESC, t2.created_at DESC, t2.id DESC
                    LIMIT 1
                ) AS closing_odometer,
                (
                    SELECT t2.trip_date
                    FROM public.trips t2
                    WHERE t2.vehicle_id = base.vehicle_id
                      AND t2.trip_date >= v_month
                      AND t2.trip_date < v_end
                    ORDER BY t2.trip_date DESC, t2.created_at DESC, t2.id DESC
                    LIMIT 1
                ) AS last_trip_date
            FROM public.trips t
            WHERE t.vehicle_id = base.vehicle_id
              AND t.trip_date >= v_month
              AND t.trip_date < v_end
        ) tr ON TRUE
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'vehicle_id', i.vehicle_id,
            'plate', i.plate,
            'balance_id', i.balance_id,
            'has_balance', i.balance_id IS NOT NULL,
            'fixed', (i.balance_id IS NOT NULL
                      AND (i.fixed_at IS NOT NULL
                        OR COALESCE(i.opening_fuel_manual, FALSE)
                        OR COALESCE(i.opening_odometer_manual, FALSE))),
            'fixed_at', i.fixed_at,
            'notes', i.notes,
            'opening_fuel_calculated', COALESCE(i.opening_fuel_calculated, i.calc_fuel),
            'opening_odometer_calculated', COALESCE(i.opening_odometer_calculated, i.calc_odometer),
            'opening_fuel', COALESCE(i.opening_fuel, i.calc_fuel),
            'opening_odometer', COALESCE(i.opening_odometer, i.calc_odometer),
            'opening_fuel_manual', COALESCE(i.opening_fuel_manual, FALSE),
            'opening_odometer_manual', COALESCE(i.opening_odometer_manual, FALSE),
            'opening_fuel_delta', COALESCE(i.opening_fuel, i.calc_fuel)
                                  - COALESCE(i.opening_fuel_calculated, i.calc_fuel),
            'opening_odometer_delta', COALESCE(i.opening_odometer, i.calc_odometer)
                                      - COALESCE(i.opening_odometer_calculated, i.calc_odometer),
            'trips_count', COALESCE(i.trips_count, 0),
            'closing_fuel', COALESCE(i.closing_fuel, COALESCE(i.opening_fuel, i.calc_fuel)),
            'closing_odometer', COALESCE(i.closing_odometer, COALESCE(i.opening_odometer, i.calc_odometer)),
            'last_trip_date', i.last_trip_date
        )
        ORDER BY i.plate
    ), '[]'::jsonb)
    INTO v_result
    FROM info i;

    RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.get_monthly_control_points(DATE, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_monthly_control_points(DATE, UUID[]) TO authenticated;

-- ------------------------------------------------------------
-- 9. RPC: мягкие предупреждения о незафиксированных контрольных точках.
--    Срабатывает, когда в месяце уже есть выезды, а контрольная точка
--    на 1-е число этого месяца (или предыдущего месяца, если в нём
--    тоже есть выезды) не зафиксирована и не скорректирована вручную.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_unfixed_control_warnings(
    p_month DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_today DATE := (NOW() AT TIME ZONE 'Europe/Chisinau')::date;
    v_month DATE := date_trunc('month', COALESCE(p_month, (NOW() AT TIME ZONE 'Europe/Chisinau')::date))::date;
    v_prev_month DATE := (date_trunc('month', COALESCE(p_month, (NOW() AT TIME ZONE 'Europe/Chisinau')::date)) - INTERVAL '1 month')::date;
    v_next_month DATE := (date_trunc('month', COALESCE(p_month, (NOW() AT TIME ZONE 'Europe/Chisinau')::date)) + INTERVAL '1 month')::date;
    v_issues JSONB;
    v_trips INTEGER;
BEGIN
    IF v_uid IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.users_profiles p
        WHERE p.id = v_uid AND p.is_active
    ) THEN
        RETURN jsonb_build_object('month', v_month, 'trips_count', 0, 'issues', '[]'::jsonb);
    END IF;

    SELECT count(*)
      INTO v_trips
    FROM public.trips t
    JOIN public.vehicles v ON v.id = t.vehicle_id
    WHERE (v_uid IS NULL OR public.can_access_unit(v.unit_id))
      AND t.trip_date >= v_month
      AND t.trip_date < v_next_month;

    WITH scope AS (
        SELECT v.id AS vehicle_id, v.plate
        FROM public.vehicles v
        WHERE (v_uid IS NULL OR public.can_access_unit(v.unit_id))
    ),
    stats AS (
        SELECT
            s.vehicle_id,
            s.plate,
            (
                SELECT count(*) FROM public.trips t
                WHERE t.vehicle_id = s.vehicle_id
                  AND t.trip_date >= v_month
                  AND t.trip_date < v_next_month
            ) AS trips_count,
            (
                SELECT count(*) FROM public.trips t
                WHERE t.vehicle_id = s.vehicle_id
                  AND t.trip_date >= v_prev_month
                  AND t.trip_date < v_month
            ) AS prev_trips_count,
            cur.id AS cur_balance_id,
            cur.fixed_at AS cur_fixed_at,
            cur.opening_fuel_manual AS cur_fuel_manual,
            cur.opening_odometer_manual AS cur_odo_manual,
            prev.id AS prev_balance_id,
            prev.fixed_at AS prev_fixed_at,
            prev.opening_fuel_manual AS prev_fuel_manual,
            prev.opening_odometer_manual AS prev_odo_manual
        FROM scope s
        LEFT JOIN public.vehicle_monthly_balances cur
               ON cur.vehicle_id = s.vehicle_id AND cur.month_start = v_month
        LEFT JOIN public.vehicle_monthly_balances prev
               ON prev.vehicle_id = s.vehicle_id AND prev.month_start = v_prev_month
    ),
    flags AS (
        SELECT
            st.vehicle_id,
            st.plate,
            st.trips_count,
            st.prev_trips_count,
            (
                st.trips_count > 0
                AND (
                    st.cur_balance_id IS NULL
                    OR (
                        st.cur_fixed_at IS NULL
                        AND NOT COALESCE(st.cur_fuel_manual, FALSE)
                        AND NOT COALESCE(st.cur_odo_manual, FALSE)
                    )
                )
            ) AS current_unfixed,
            (
                st.trips_count > 0
                AND st.prev_trips_count > 0
                AND (
                    st.prev_balance_id IS NULL
                    OR (
                        st.prev_fixed_at IS NULL
                        AND NOT COALESCE(st.prev_fuel_manual, FALSE)
                        AND NOT COALESCE(st.prev_odo_manual, FALSE)
                    )
                )
            ) AS prev_unfixed
        FROM stats st
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'vehicle_id', f.vehicle_id,
            'plate', f.plate,
            'trips_count', f.trips_count,
            'prev_trips_count', f.prev_trips_count,
            'current_unfixed', f.current_unfixed,
            'prev_unfixed', f.prev_unfixed
        )
        ORDER BY f.plate
    ), '[]'::jsonb)
    INTO v_issues
    FROM flags f
    WHERE f.current_unfixed OR f.prev_unfixed;

    RETURN jsonb_build_object(
        'month', v_month,
        'trips_count', COALESCE(v_trips, 0),
        'issues', COALESCE(v_issues, '[]'::jsonb)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_unfixed_control_warnings(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_unfixed_control_warnings(DATE) TO authenticated;

-- ------------------------------------------------------------
-- 10. Бэкфилл существующих строк.
--     Ручные значения остаются фактическими, расчётные дозаполняются.
--     Пересчёт выездов при бэкфилле не запускаем.
-- ------------------------------------------------------------
DO $$
BEGIN
    PERFORM set_config('app.skip_trips_recalc', 'on', true);

    UPDATE public.vehicle_monthly_balances
       SET updated_at = NOW()
     WHERE opening_fuel_calculated IS NULL
        OR opening_odometer_calculated IS NULL
        OR fixed_at IS NULL;

    -- Контрольная точка текущего месяца: создаём недостающие строки
    -- для активных машин (для уже существующих строк ничего не меняется).
    PERFORM public.fix_monthly_control_points(
        (NOW() AT TIME ZONE 'Europe/Chisinau')::date
    );

    PERFORM set_config('app.skip_trips_recalc', '', true);
END $$;

-- ------------------------------------------------------------
-- 11. Автоматическая фиксация 1-го числа через pg_cron.
--     Планировщик работает в UTC. Кишинёв: UTC+2 зимой / UTC+3 летом,
--     поэтому 00:00 местного времени 1-го числа — это 22:00 UTC
--     (зимой) или 21:00 UTC (летом). Задача запускается ежедневно
--     в оба часа; функция фиксирует только уже наступивший месяц
--     и повторно ничего не меняет.
-- ------------------------------------------------------------
DO $$
DECLARE
    v_job BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
        BEGIN
            EXECUTE 'CREATE EXTENSION IF NOT EXISTS pg_cron';
        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'pg_cron не установлен: %', SQLERRM;
        END;
    END IF;
END $$;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            IF EXISTS (
                SELECT 1 FROM cron.job
                WHERE jobname = 'fire-fuel-monthly-control-points'
            ) THEN
                PERFORM cron.unschedule('fire-fuel-monthly-control-points');
            END IF;

            PERFORM cron.schedule(
                'fire-fuel-monthly-control-points',
                '0 21,22 * * *',
                $cron$SELECT public.fix_monthly_control_points((NOW() AT TIME ZONE 'Europe/Chisinau')::date);$cron$
            );
        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'Не удалось запланировать cron-задачу: %', SQLERRM;
        END;
    END IF;
END $$;

COMMIT;

-- ============================================================
-- Проверка после применения:
--
-- 1. Поля и типы:
-- SELECT column_name, data_type, is_generated, generation_expression
-- FROM information_schema.columns
-- WHERE table_schema='public' AND table_name='vehicle_monthly_balances'
--   AND (column_name LIKE 'opening_%' OR column_name = 'fixed_at')
-- ORDER BY ordinal_position;
--
-- 2. Контрольные точки текущего месяца:
-- SELECT count(*) AS rows,
--        count(*) FILTER (WHERE fixed_at IS NOT NULL) AS fixed,
--        count(*) FILTER (WHERE opening_fuel_delta <> 0) AS fuel_corrections,
--        count(*) FILTER (WHERE opening_odometer_delta <> 0) AS odo_corrections
-- FROM public.vehicle_monthly_balances
-- WHERE month_start = date_trunc('month', (NOW() AT TIME ZONE 'Europe/Chisinau')::date)::date;
--
-- 3. Задача cron:
-- SELECT jobid, jobname, schedule, command, active FROM cron.job;
-- ============================================================
