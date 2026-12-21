-- ============================================================
-- Системный пересчёт цепочки спидометра.
--
-- Проблема: при изменении начала месяца или добавлении выезда
-- задним числом (в т.ч. «Смены караула») топливо пересчитывалось,
-- а odometer_start/odometer уже существующих выездов оставались
-- прежними. В результате в цепочке спидометра появлялись разрывы
-- и «сдвинутые» показания (например, смена на 05.12 получала
-- спидометр начала месяца 70858, хотя выезд 04.12 уже закончился
-- на 70864).
--
-- Решение:
--   1) Новая функция recalculate_vehicle_odometer_chain(vehicle,
--      from_date) пересобирает odometer_start/odometer всех выездов
--      помесячно, начиная с месяца p_from_date: за начало месяца
--      берётся opening_odometer месячного учёта (ручной или
--      заполненный), иначе — закрытие предыдущего месяца / карточка
--      машины / фактическое начало из существующих выездов; далее
--      odometer = odometer_start + distance в порядке
--      (trip_date, created_at, id). Для пустых старых начал
--      (opening_odometer = 0, не ручное) берётся фактическое начало
--      из уже существующих выездов, чтобы не обнулить цепочку.
--   2) recalculate_vehicle_trips_from теперь пересчитывает и
--      спидометр, и топливо. Его вызывают:
--        * триггер изменения/удаления выезда — задним числом
--          добавленная смена или любой выезд сразу выравнивает
--          цепочку спидометра до конца месяца и далее;
--        * триггер изменения месячного учёта — смена начала месяца
--          (спидометра или топлива) пересчитывает все выезды с этого
--          месяца и последующие месяцы;
--        * RPC recalculate_trips_for_vehicle /
--          recalculate_all_trips — ручной пересчёт тоже чинит
--          цепочку спидометра.
--   3) Защита от рекурсии триггеров через app.skip_trips_recalc.
--   4) Бэкфилл: исправляем пустые (0, не ручные) начала месяцев по
--      фактическим выездам и пересчитываем цепочки всех машин.
--
-- Применять после 20261221000002_bulk_shift_duty_skip_no_fuel.sql.
-- Миграция идемпотентна: повторное применение не меняет результат.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Пересборка цепочки спидометра одной машины
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recalculate_vehicle_odometer_chain(
    p_vehicle_id UUID,
    p_from_date DATE
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_from_month DATE;
    v_month DATE;
    v_running NUMERIC;
    v_opening NUMERIC;
    v_bal_id UUID;
    v_bal_odo NUMERIC;
    v_bal_manual BOOLEAN;
    v_trip RECORD;
    v_new_start NUMERIC;
    v_new_end NUMERIC;
    v_updated INT := 0;
BEGIN
    IF p_vehicle_id IS NULL OR p_from_date IS NULL THEN
        RETURN 0;
    END IF;

    v_from_month := date_trunc('month', p_from_date)::date;

    -- Начальное значение перед первым пересчитываемым месяцем:
    -- последний выезд до месяца, затем более ранний месячный учёт,
    -- затем начальный спидометр из карточки машины.
    SELECT t.odometer INTO v_running
    FROM public.trips t
    WHERE t.vehicle_id = p_vehicle_id
      AND t.trip_date < v_from_month
    ORDER BY t.trip_date DESC, t.created_at DESC, t.id DESC
    LIMIT 1;

    IF v_running IS NULL THEN
        SELECT b.opening_odometer INTO v_running
        FROM public.vehicle_monthly_balances b
        WHERE b.vehicle_id = p_vehicle_id
          AND b.month_start < v_from_month
        ORDER BY b.month_start DESC
        LIMIT 1;
    END IF;

    IF v_running IS NULL THEN
        SELECT v.odometer_start INTO v_running
        FROM public.vehicles v
        WHERE v.id = p_vehicle_id;
    END IF;

    FOR v_month IN
        SELECT x.m
        FROM (
            SELECT date_trunc('month', t.trip_date)::date AS m
            FROM public.trips t
            WHERE t.vehicle_id = p_vehicle_id
              AND t.trip_date >= v_from_month
            UNION
            SELECT b.month_start AS m
            FROM public.vehicle_monthly_balances b
            WHERE b.vehicle_id = p_vehicle_id
              AND b.month_start >= v_from_month
        ) x
        ORDER BY x.m
    LOOP
        v_opening := NULL;
        v_bal_id := NULL;
        v_bal_odo := NULL;
        v_bal_manual := NULL;

        SELECT b.id, b.opening_odometer, b.opening_odometer_manual
          INTO v_bal_id, v_bal_odo, v_bal_manual
        FROM public.vehicle_monthly_balances b
        WHERE b.vehicle_id = p_vehicle_id
          AND b.month_start = v_month
        LIMIT 1;

        IF v_bal_id IS NOT NULL THEN
            IF v_bal_manual THEN
                v_opening := v_bal_odo;
            ELSIF v_bal_odo IS NOT NULL AND v_bal_odo > 0 THEN
                v_opening := v_bal_odo;
            END IF;
        END IF;

        IF v_opening IS NULL THEN
            IF v_running IS NOT NULL AND v_running > 0 THEN
                v_opening := v_running;
            ELSE
                -- Старые строки месячного учёта с opening_odometer = 0
                -- (не ручные): берём фактическое начало из выездов.
                SELECT t.odometer_start INTO v_opening
                FROM public.trips t
                WHERE t.vehicle_id = p_vehicle_id
                  AND t.trip_date >= v_month
                  AND t.trip_date < (v_month + INTERVAL '1 month')::date
                  AND t.odometer_start > 0
                ORDER BY t.trip_date, t.created_at, t.id
                LIMIT 1;

                IF v_opening IS NULL THEN
                    SELECT t.odometer INTO v_opening
                    FROM public.trips t
                    WHERE t.vehicle_id = p_vehicle_id
                      AND t.trip_date >= v_month
                      AND t.trip_date < (v_month + INTERVAL '1 month')::date
                      AND t.odometer > 0
                    ORDER BY t.trip_date, t.created_at, t.id
                    LIMIT 1;
                END IF;

                v_opening := COALESCE(v_opening, 0);
            END IF;
        END IF;

        v_running := v_opening;

        FOR v_trip IN
            SELECT t.id, COALESCE(t.distance, 0) AS distance
            FROM public.trips t
            WHERE t.vehicle_id = p_vehicle_id
              AND t.trip_date >= v_month
              AND t.trip_date < (v_month + INTERVAL '1 month')::date
            ORDER BY t.trip_date, t.created_at, t.id
        LOOP
            v_new_start := v_running;
            v_new_end := v_running + v_trip.distance;

            UPDATE public.trips
               SET odometer_start = v_new_start,
                   odometer = v_new_end
             WHERE id = v_trip.id
               AND (odometer_start IS DISTINCT FROM v_new_start
                    OR odometer IS DISTINCT FROM v_new_end);

            IF FOUND THEN
                v_updated := v_updated + 1;
            END IF;

            v_running := v_new_end;
        END LOOP;
    END LOOP;

    RETURN v_updated;
END $$;

REVOKE ALL ON FUNCTION public.recalculate_vehicle_odometer_chain(UUID, DATE) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 2. Общий пересчёт выездов: спидометр + топливо
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recalculate_vehicle_trips_from(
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
    v_prev_guard TEXT;
BEGIN
    IF p_vehicle_id IS NULL OR p_from_date IS NULL THEN
        RETURN;
    END IF;

    v_prev_guard := COALESCE(current_setting('app.skip_trips_recalc', true), '');
    PERFORM set_config('app.skip_trips_recalc', 'on', true);

    -- Сначала выравниваем цепочку спидометра от начала месяца,
    -- затем цепочку топлива от p_from_date.
    PERFORM public.recalculate_vehicle_odometer_chain(p_vehicle_id, p_from_date);

    FOR r IN
        SELECT id
        FROM public.trips
        WHERE vehicle_id = p_vehicle_id
          AND trip_date >= p_from_date
        ORDER BY trip_date, created_at, id
    LOOP
        UPDATE public.trips SET updated_at = NOW() WHERE id = r.id;
    END LOOP;

    PERFORM set_config('app.skip_trips_recalc', v_prev_guard, true);
END $$;

-- ------------------------------------------------------------
-- 3. Триггер пересчёта после изменения выезда
--    (защита от рекурсии через app.skip_trips_recalc)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_recalculate_trips_after_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF current_setting('app.skip_trips_recalc', true) = 'on' THEN
        RETURN NULL;
    END IF;
    IF pg_trigger_depth() > 1 THEN
        RETURN NULL;
    END IF;

    IF TG_OP = 'INSERT' THEN
        PERFORM recalculate_vehicle_trips_from(NEW.vehicle_id, NEW.trip_date);
        PERFORM sync_vehicle_month_openings(NEW.vehicle_id, NEW.trip_date);
    ELSIF TG_OP = 'DELETE' THEN
        PERFORM recalculate_vehicle_trips_from(OLD.vehicle_id, OLD.trip_date);
        PERFORM sync_vehicle_month_openings(OLD.vehicle_id, OLD.trip_date);
    ELSIF OLD.vehicle_id IS DISTINCT FROM NEW.vehicle_id THEN
        PERFORM recalculate_vehicle_trips_from(OLD.vehicle_id, OLD.trip_date);
        PERFORM sync_vehicle_month_openings(OLD.vehicle_id, OLD.trip_date);
        PERFORM recalculate_vehicle_trips_from(NEW.vehicle_id, NEW.trip_date);
        PERFORM sync_vehicle_month_openings(NEW.vehicle_id, NEW.trip_date);
    ELSE
        PERFORM recalculate_vehicle_trips_from(NEW.vehicle_id, LEAST(OLD.trip_date, NEW.trip_date));
        PERFORM sync_vehicle_month_openings(NEW.vehicle_id, LEAST(OLD.trip_date, NEW.trip_date));
    END IF;
    RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.trg_recalculate_trips_after_change() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 4. Триггер месячного учёта: при смене начала месяца
--    пересчитываются спидометр и топливо с этого месяца
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_monthly_balance_recalculate()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF current_setting('app.skip_trips_recalc', true) = 'on' THEN
        RETURN NULL;
    END IF;
    IF pg_trigger_depth() > 1 THEN
        RETURN NULL;
    END IF;

    IF TG_OP = 'DELETE' THEN
        PERFORM recalculate_vehicle_trips_from(OLD.vehicle_id, OLD.month_start);
        PERFORM sync_vehicle_month_openings(OLD.vehicle_id, OLD.month_start);
    ELSE
        PERFORM recalculate_vehicle_trips_from(NEW.vehicle_id, NEW.month_start);
        PERFORM sync_vehicle_month_openings(NEW.vehicle_id, NEW.month_start);
    END IF;
    RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.trg_monthly_balance_recalculate() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 5. Бэкфилл данных
-- ------------------------------------------------------------
-- 5.1. Пустые (0, не ручные) начала месяцев, для которых есть выезды:
--      подставляем фактическое начало из выездов месяца.
WITH openings AS (
    SELECT b.id,
           COALESCE(
               (
                   SELECT t.odometer_start
                   FROM public.trips t
                   WHERE t.vehicle_id = b.vehicle_id
                     AND t.trip_date >= b.month_start
                     AND t.trip_date < (b.month_start + INTERVAL '1 month')::date
                     AND t.odometer_start > 0
                   ORDER BY t.trip_date, t.created_at, t.id
                   LIMIT 1
               ),
               (
                   SELECT t.odometer
                   FROM public.trips t
                   WHERE t.vehicle_id = b.vehicle_id
                     AND t.trip_date >= b.month_start
                     AND t.trip_date < (b.month_start + INTERVAL '1 month')::date
                     AND t.odometer > 0
                   ORDER BY t.trip_date, t.created_at, t.id
                   LIMIT 1
               )
           ) AS derived
    FROM public.vehicle_monthly_balances b
    WHERE NOT b.opening_odometer_manual
      AND b.opening_odometer = 0
)
UPDATE public.vehicle_monthly_balances b
SET opening_odometer = o.derived
FROM openings o
WHERE b.id = o.id
  AND o.derived IS NOT NULL
  AND o.derived > 0;

-- 5.2. Пересобираем цепочки спидометра и топлива всех машин
--      с самой ранней даты выездов (идемпотентно).
DO $$
DECLARE
    r RECORD;
    v_min_date DATE;
    v_vehicles INT := 0;
BEGIN
    SELECT MIN(trip_date) INTO v_min_date FROM public.trips;
    IF v_min_date IS NULL THEN
        RETURN;
    END IF;

    FOR r IN SELECT id FROM public.vehicles ORDER BY plate
    LOOP
        PERFORM public.recalculate_vehicle_trips_from(r.id, v_min_date);
        v_vehicles := v_vehicles + 1;
    END LOOP;

    RAISE NOTICE 'Цепочка спидометра и топлива пересчитана для машин: %', v_vehicles;
END $$;

COMMIT;

-- ============================================================
-- Контроль после применения (по желанию, выполнять по одному):
--
-- 1. Разрывы цепочки спидометра внутри месяца (ожидается 0 строк):
-- WITH x AS (
--   SELECT t.*,
--          COALESCE(b.opening_odometer_manual, FALSE) AS manual_open,
--          b.opening_odometer,
--          LAG(t.odometer) OVER (PARTITION BY t.vehicle_id, date_trunc('month', t.trip_date)
--                                ORDER BY t.trip_date, t.created_at, t.id) AS prev_odo
--   FROM public.trips t
--   LEFT JOIN public.vehicle_monthly_balances b
--     ON b.vehicle_id = t.vehicle_id
--    AND b.month_start = date_trunc('month', t.trip_date)::date
-- )
-- SELECT count(*) AS breaks
-- FROM x
-- WHERE (prev_odo IS NOT NULL AND odometer_start IS DISTINCT FROM prev_odo)
--    OR odometer IS DISTINCT FROM (odometer_start + COALESCE(distance, 0))
--    OR (prev_odo IS NULL AND manual_open AND odometer_start IS DISTINCT FROM opening_odometer);
--
-- 2. Изменение начала месяца пересчитывает спидометр:
-- UPDATE public.vehicle_monthly_balances
-- SET opening_odometer = opening_odometer + 0, opening_odometer_manual = TRUE
-- WHERE id = '<id строки месяца>';
-- -- после этого odometer_start первого выезда месяца равен новому opening_odometer.
-- ============================================================
