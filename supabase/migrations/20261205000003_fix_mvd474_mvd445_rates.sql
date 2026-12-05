-- ============================================================
-- Миграция 20261205000003: правильные ставки смены и «без насоса» для СВПЧ-7
-- (МВД 474 — АЦ 40 ЗИЛ 131, МВД 445 — АЦ 40 DONGFENG CLW5170GXFPM80)
--
-- Что не так было в базе:
--   МВД 474: норма смены стояла 0.7500 л/смена -> смена (3 мин) списывала 0.750 л.
--            По эксплуатационной карточке смена = 3 мин × 0.15 л/мин = 0.450 л.
--   МВД 445: норма «без насоса» стояла 0.1500 л/мин (норма ЗИЛ) вместо 0.1200 л/мин
--            у DONGFENG. Из-за этого выезд 02.12.2026 (3 км по городу + 15 мин без насоса)
--            считался как 3 × 28.12/100 + 15 × 0.15 = 3.0936 -> 3.090 л вместо 2.644 л.
--   МВД 445: норма смены 0.6000 л/смена заменяется на 0.1200 л/мин
--            (5 мин × 0.12 = 0.600 л — результат не меняется, единицы становятся как в карточке).
--
-- Что делает миграция:
--   1) Правит нормы для приказов 2026 года по обеим машинам.
--   2) Пересчитывает все выезды этих машин: триггер сам пересобирает расход и цепочку остатков.
--   3) Синхронизирует месячные остатки (если строки месячных балансов есть).
--   4) Выводит проверочные выборки (последний SELECT — выезды с новыми цифрами).
--
-- Запуск: целиком в редакторе запросов Supabase (или psql) от имени владельца БД.
-- Миграцию можно запускать повторно — значения идемпотентны.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 0. Контроль: обе машины должны находиться в СВПЧ-7
-- ------------------------------------------------------------
DO $$
DECLARE v_cnt INT;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM vehicles v
    JOIN units u ON u.id = v.unit_id
    WHERE u.name = 'СВПЧ-7 по охране г.Дубоссары'
      AND REPLACE(v.plate, ' ', '') IN ('МВД474', 'МВД445');

    IF v_cnt <> 2 THEN
        RAISE EXCEPTION 'Ожидались МВД 474 и МВД 445 в подразделении СВПЧ-7 — найдено % машин. Миграция прервана.', v_cnt;
    END IF;
END $$;

-- ------------------------------------------------------------
-- 1. Нормы: МВД 474 — смена 0.1500 л/мин (3 мин = 0.450 л)
-- ------------------------------------------------------------
UPDATE fuel_norms fn
SET norm = 0.1500, unit = 'л/мин'
FROM vehicles v, fuel_orders o, units u
WHERE fn.vehicle_id = v.id
  AND fn.order_id = o.id
  AND v.unit_id = u.id
  AND u.name = 'СВПЧ-7 по охране г.Дубоссары'
  AND REPLACE(v.plate, ' ', '') = 'МВД474'
  AND fn.work_type = 'shift'
  AND o.valid_from <= DATE '2026-12-31'
  AND (o.valid_to IS NULL OR o.valid_to >= DATE '2026-01-01');

-- ------------------------------------------------------------
-- 2. Нормы: МВД 445 — «без насоса» 0.1200 л/мин
-- ------------------------------------------------------------
UPDATE fuel_norms fn
SET norm = 0.1200, unit = 'л/мин'
FROM vehicles v, fuel_orders o, units u
WHERE fn.vehicle_id = v.id
  AND fn.order_id = o.id
  AND v.unit_id = u.id
  AND u.name = 'СВПЧ-7 по охране г.Дубоссары'
  AND REPLACE(v.plate, ' ', '') = 'МВД445'
  AND fn.work_type = 'no_pump'
  AND o.valid_from <= DATE '2026-12-31'
  AND (o.valid_to IS NULL OR o.valid_to >= DATE '2026-01-01');

-- ------------------------------------------------------------
-- 3. Нормы: МВД 445 — смена 0.1200 л/мин (5 мин = 0.600 л)
-- ------------------------------------------------------------
UPDATE fuel_norms fn
SET norm = 0.1200, unit = 'л/мин'
FROM vehicles v, fuel_orders o, units u
WHERE fn.vehicle_id = v.id
  AND fn.order_id = o.id
  AND v.unit_id = u.id
  AND u.name = 'СВПЧ-7 по охране г.Дубоссары'
  AND REPLACE(v.plate, ' ', '') = 'МВД445'
  AND fn.work_type = 'shift'
  AND o.valid_from <= DATE '2026-12-31'
  AND (o.valid_to IS NULL OR o.valid_to >= DATE '2026-01-01');

-- ------------------------------------------------------------
-- 4. Гарантируем наличие строк норм по всем приказам 2026 года
-- ------------------------------------------------------------
INSERT INTO fuel_norms (order_id, vehicle_id, work_type, norm, unit)
SELECT o.id, v.id, w.t, w.n, 'л/мин'
FROM (VALUES ('МВД474', 'shift',    0.1500::NUMERIC),
             ('МВД445', 'shift',    0.1200::NUMERIC),
             ('МВД445', 'no_pump',  0.1200::NUMERIC)) AS w(plate, t, n)
JOIN vehicles v   ON REPLACE(v.plate, ' ', '') = w.plate
JOIN units u      ON u.id = v.unit_id AND u.name = 'СВПЧ-7 по охране г.Дубоссары'
JOIN fuel_orders o ON o.valid_from <= DATE '2026-12-31'
                  AND (o.valid_to IS NULL OR o.valid_to >= DATE '2026-01-01')
ON CONFLICT (order_id, vehicle_id, work_type)
DO UPDATE SET norm = EXCLUDED.norm, unit = 'л/мин';

-- ------------------------------------------------------------
-- 5. Пересчёт выездов обеих машин
--    UPDATE триггер пересчитывает расход по новым нормам и пересобирает
--    цепочку остатков (fuel_start -> fuel_left). Ручные значения
--    (fuel_start_manual, fuel_left_manual, fuel_used_manual) не трогаем.
-- ------------------------------------------------------------
DO $$
DECLARE
    r RECORD;
    v_ok INT := 0;
    v_err INT := 0;
BEGIN
    FOR r IN
        SELECT t.id
        FROM trips t
        JOIN vehicles v ON v.id = t.vehicle_id
        JOIN units u    ON u.id = v.unit_id
        WHERE u.name = 'СВПЧ-7 по охране г.Дубоссары'
          AND REPLACE(v.plate, ' ', '') IN ('МВД474', 'МВД445')
        ORDER BY t.vehicle_id, t.trip_date, t.created_at, t.id
    LOOP
        BEGIN
            UPDATE trips SET updated_at = NOW() WHERE id = r.id;
            v_ok := v_ok + 1;
        EXCEPTION WHEN others THEN
            v_err := v_err + 1;
            RAISE NOTICE 'Выезд % не пересчитан: %', r.id, SQLERRM;
        END;
    END LOOP;
    RAISE NOTICE 'Пересчитано выездов: %, пропущено: %', v_ok, v_err;
END $$;

-- ------------------------------------------------------------
-- 6. Синхронизация месячных остатков (если для этих машин есть строки балансов)
-- ------------------------------------------------------------
DO $$
DECLARE r RECORD;
BEGIN
    FOR r IN
        SELECT v.id AS vehicle_id,
               (SELECT MIN(t.trip_date) FROM trips t WHERE t.vehicle_id = v.id) AS first_trip
        FROM vehicles v
        JOIN units u ON u.id = v.unit_id
        WHERE u.name = 'СВПЧ-7 по охране г.Дубоссары'
          AND REPLACE(v.plate, ' ', '') IN ('МВД474', 'МВД445')
    LOOP
        IF r.first_trip IS NOT NULL THEN
            PERFORM sync_vehicle_month_openings(r.vehicle_id, r.first_trip);
        END IF;
    END LOOP;
END $$;

COMMIT;

-- ============================================================
-- ПРОВЕРКА (в редакторе Supabase показывается результат только последнего SELECT —
-- запускайте запросы по очереди)
-- ============================================================

-- Проверка 1. Нормы после исправления
SELECT v.plate, o.season, fn.work_type, fn.norm, fn.unit
FROM fuel_norms fn
JOIN vehicles v   ON v.id = fn.vehicle_id
JOIN units u      ON u.id = v.unit_id
JOIN fuel_orders o ON o.id = fn.order_id
WHERE u.name = 'СВПЧ-7 по охране г.Дубоссары'
  AND REPLACE(v.plate, ' ', '') IN ('МВД474', 'МВД445')
  AND fn.work_type IN ('shift', 'no_pump')
ORDER BY v.plate, o.season, fn.work_type;

-- Проверка 2. Выезды с пересчитанными расходом и остатками
SELECT v.plate,
       t.trip_date,
       t.work_description,
       t.city_km,
       t.no_pump_min,
       t.shift_duty_min,
       t.fuel_start,
       t.fuel_start_manual,
       t.fuel_used,
       t.fuel_filled,
       t.fuel_left,
       (t.fuel_start + COALESCE(t.fuel_filled, 0) - t.fuel_used) AS control_left
FROM trips t
JOIN vehicles v ON v.id = t.vehicle_id
JOIN units u    ON u.id = v.unit_id
WHERE u.name = 'СВПЧ-7 по охране г.Дубоссары'
  AND REPLACE(v.plate, ' ', '') IN ('МВД474', 'МВД445')
ORDER BY v.plate, t.trip_date, t.created_at, t.id;

-- Проверка 3 (справочная). Все нормы по машинам СВПЧ-7 — для сверки с эксплуатационными
-- карточками. В базе часть норм заведена вручную, поэтому смену/без насоса стоит
-- сверить у всех машин подразделения (у МВД 443 — такой же DONGFENG).
-- SELECT v.plate, v.brand, o.season, fn.work_type, fn.norm, fn.unit
-- FROM fuel_norms fn
-- JOIN vehicles v    ON v.id = fn.vehicle_id
-- JOIN units u       ON u.id = v.unit_id
-- JOIN fuel_orders o ON o.id = fn.order_id
-- WHERE u.name = 'СВПЧ-7 по охране г.Дубоссары'
-- ORDER BY v.plate, o.season, fn.work_type;

-- ============================================================
-- ОПЦИЯ (по желанию): завести месячные балансы декабря для этих машин.
-- У МВД 474 и МВД 445 строки vehicle_monthly_balances за декабрь 2026 отсутствуют
-- (opening_fuel пуст), поэтому цепочка остатков внутри месяца идёт от первого выезда.
-- Раскомментируйте, если нужны строки балансов. opening_fuel_manual = TRUE —
-- значение не перетирается автоматической синхронизацией.
-- ============================================================
-- INSERT INTO vehicle_monthly_balances
--     (vehicle_id, month_start, opening_fuel, opening_odometer,
--      opening_fuel_manual, opening_odometer_manual, notes)
-- SELECT v.id,
--        date_trunc('month', MIN(t.trip_date))::date,
--        MIN(t.fuel_start),
--        0,
--        TRUE,
--        FALSE,
--        'Создан при исправлении норм 2026-12-05'
-- FROM trips t
-- JOIN vehicles v ON v.id = t.vehicle_id
-- JOIN units u    ON u.id = v.unit_id
-- WHERE u.name = 'СВПЧ-7 по охране г.Дубоссары'
--   AND REPLACE(v.plate, ' ', '') IN ('МВД474', 'МВД445')
-- GROUP BY v.id, date_trunc('month', MIN(t.trip_date))::date
-- ON CONFLICT (vehicle_id, month_start) DO NOTHING;
