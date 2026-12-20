-- ============================================================
-- Точный остаток топлива без построчного округления
--
-- Ранее остаток в баке округлялся до сотых на каждом шаге
-- (K = ROUND(K_prev + заправлено - расход, 2)), чтобы повторять
-- бумажную эксплуатационную карточку. Теперь остаток хранится и
-- рассчитывается точно:
--   * fuel_used, fuel_start, fuel_left, fuel_left_calculated — NUMERIC
--     без фиксированного масштаба (значения не округляются);
--   * opening_fuel в месячном учёте — NUMERIC без фиксированного масштаба;
--   * триггер выезда больше не вызывает ROUND для остатка;
--   * все выезды пересчитываются по цепочке.
--
-- Расход и остаток хранятся с той точностью, которая получилась при
-- расчёте; округление остаётся только при отображении и в выгрузках
-- (2 или 3 знака после запятой в зависимости от настройки).
--
-- Применять после 20261219000003_cleanup_legacy_fuel_stats_rpcs.sql.
-- Миграция идемпотентна: её можно применять повторно.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Точность хранения остатков
--    Представление журнала зависит от типов колонок trips,
--    поэтому его нужно снять и создать заново.
-- ------------------------------------------------------------
DROP VIEW IF EXISTS public.v_trips_detailed;

ALTER TABLE public.trips
    ALTER COLUMN fuel_used TYPE NUMERIC,
    ALTER COLUMN fuel_start TYPE NUMERIC,
    ALTER COLUMN fuel_left TYPE NUMERIC,
    ALTER COLUMN fuel_left_calculated TYPE NUMERIC;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'vehicle_monthly_balances'
          AND column_name = 'opening_fuel'
    ) THEN
        EXECUTE 'ALTER TABLE public.vehicle_monthly_balances '
             || 'ALTER COLUMN opening_fuel TYPE NUMERIC';
    END IF;
END $$;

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

-- ------------------------------------------------------------
-- 2. Триггер выезда: остаток без округления
-- ------------------------------------------------------------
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
        IF NEW.fuel_start IS NULL THEN RAISE EXCEPTION 'Укажите остаток топлива на начало'; END IF;
        v_prev := NEW.fuel_start;
    ELSE
        v_prev := get_previous_fuel_left(
            NEW.vehicle_id, NEW.trip_date,
            CASE WHEN TG_OP = 'UPDATE' THEN NEW.id ELSE NULL END
        );
    END IF;
    NEW.fuel_start := v_prev;

    IF NEW.odometer_start IS NOT NULL AND NEW.odometer < NEW.odometer_start THEN
        RAISE EXCEPTION 'Показания спидометра на конец (%) меньше, чем на начало (%)', NEW.odometer, NEW.odometer_start;
    END IF;

    -- Остаток без округления: K = K_prev + заправлено - расход.
    v_calc_left := v_prev + COALESCE(NEW.fuel_filled, 0) - COALESCE(NEW.fuel_used, 0);
    NEW.fuel_left_calculated := v_calc_left;

    IF NEW.fuel_left_manual THEN
        IF NEW.fuel_left IS NULL THEN RAISE EXCEPTION 'Укажите остаток в баке'; END IF;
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

-- ------------------------------------------------------------
-- 3. Пересчёт всех выездов по новой (точной) цепочке
--    Обновление самого первого выезда машины запускает цепной
--    пересчёт всей цепочки (триггер trips_recalculate_after_change).
--    Ошибка по одной машине не отменяет пересчёт остальных — она
--    попадёт в NOTICE и итоговое исключение после проверки.
-- ------------------------------------------------------------
DO $$
DECLARE
    r RECORD;
    v_done INT := 0;
    v_failed TEXT := '';
BEGIN
    FOR r IN
        SELECT DISTINCT ON (t.vehicle_id) t.vehicle_id, t.id, v.plate
        FROM trips t
        JOIN vehicles v ON v.id = t.vehicle_id
        ORDER BY t.vehicle_id, t.trip_date, t.created_at, t.id
    LOOP
        BEGIN
            UPDATE trips SET updated_at = NOW() WHERE id = r.id;
            v_done := v_done + 1;
        EXCEPTION WHEN OTHERS THEN
            v_failed := v_failed || CASE WHEN v_failed = '' THEN '' ELSE '; ' END
                        || r.plate || ' — ' || SQLERRM;
        END;
    END LOOP;
    RAISE NOTICE 'Пересчитано машин: %. Не удалось: %', v_done,
        COALESCE(NULLIF(v_failed, ''), 'нет');
    IF v_failed <> '' THEN
        RAISE EXCEPTION 'Не удалось пересчитать выезды: %', v_failed;
    END IF;
END;
$$;

-- ------------------------------------------------------------
-- 4. Самопроверка: у автоматических остатков не должно быть
--    расхождений даже в младшем знаке.
-- ------------------------------------------------------------
DO $$
DECLARE
    v_bad INT;
BEGIN
    SELECT COUNT(*) INTO v_bad
    FROM trips t
    WHERE t.fuel_left_manual = FALSE
      AND t.fuel_left IS DISTINCT FROM
          (t.fuel_start + COALESCE(t.fuel_filled, 0) - COALESCE(t.fuel_used, 0));
    IF v_bad > 0 THEN
        RAISE EXCEPTION 'Остаток не совпадает с точным расчётом в % строках', v_bad;
    END IF;
END;
$$;

COMMIT;

-- ============================================================
-- Проверка после применения (выполнять по одному запросу):
--
-- 1. Типы колонок: fuel_used, fuel_start, fuel_left,
--    fuel_left_calculated, opening_fuel — numeric без фиксированного масштаба.
-- SELECT table_name, column_name, numeric_precision, numeric_scale
-- FROM information_schema.columns
-- WHERE table_schema = 'public'
--   AND ((table_name = 'trips' AND column_name IN
--         ('fuel_used', 'fuel_start', 'fuel_left', 'fuel_left_calculated'))
--     OR (table_name = 'vehicle_monthly_balances' AND column_name = 'opening_fuel'))
-- ORDER BY table_name, column_name;
--
-- 2. Остатки не должны расходиться с точным расчётом (пустой результат):
-- SELECT v.plate, t.trip_date, t.fuel_start, t.fuel_filled, t.fuel_used, t.fuel_left
-- FROM trips t JOIN vehicles v ON v.id = t.vehicle_id
-- WHERE t.fuel_left_manual = FALSE
--   AND t.fuel_left IS DISTINCT FROM
--       (t.fuel_start + COALESCE(t.fuel_filled, 0) - COALESCE(t.fuel_used, 0))
-- ORDER BY v.plate, t.trip_date, t.created_at;
-- ============================================================
