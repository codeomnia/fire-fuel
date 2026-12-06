-- ============================================================
-- Миграция 20261206000001: нормы ГСМ СВПЧ-8 по фотографиям
-- эксплуатационных карточек (МВД 441, 440, 442, 444)
-- ============================================================
-- Сверка с карточками (зимние значения; у МВД 440 зима = лето).
-- Летние значения для МВД 441/442/444 взяты из приказа 2026 г.
-- (в сиде: 44,83 и 43,57); в фотокарточках указана только зима.
--
--   МВД 441 (АЦ 3,2-40 ЗИЛ 433114):
--     пробег 47,82 л/100 км; насос 0,420 л/мин; без насоса 0,160 л/мин
--   МВД 440 (АЦ 40 DONGFENG DFL1140B2):
--     пробег 34,16 л/100 км; насос 0,200 л/мин; без насоса 0,150 л/мин
--   МВД 442 (АЦ 2,5-40 ЗИЛ 433362):
--     пробег 46,48 л/100 км; насос 0,330 л/мин; без насоса 0,150 л/мин
--   МВД 444 (АЦ 40 ЗИЛ 130):
--     пробег 46,48 л/100 км; насос 0,330 л/мин; без насоса 0,150 л/мин
--
-- Что было в базе (сид 2026 г.):
--   * пробег совпадал с карточками (строки work_type = 'mileage');
--   * у МВД 441, 442, 444 отсутствовала норма 'pump' — минуты работы
--     с насосом списывались как 0;
--   * у всех четырёх отсутствовала норма 'no_pump' — минуты работы
--     без насоса списывались как 0;
--   * после перехода расчёта на city_km/highway_km (миграция
--     20261201000001) в базе остались только строки 'mileage',
--     поэтому городской и загородный пробег тоже могли считаться как 0.
--
-- Что делает миграция:
--   1) заводит/исправляет city, highway, pump, no_pump, shift и mileage
--      для четырёх машин по обоим приказам 2026 года (зима и лето);
--   2) для остальных машин СВПЧ-8, у которых нет city/highway, переносит
--      старую единую норму 'mileage' в 'city' и 'highway' (только если
--      строк ещё нет — существующие значения не перетираются);
--   3) пересчитывает все выезды этих машин;
--   4) синхронизирует месячные остатки.
--
-- Допущение: в карточках указана одна норма на километр, отдельной
-- загородной нормы нет. Для четырёх машин highway временно равен city;
-- если появится загородная норма, её нужно поправить отдельно.
--
-- Предусловие: применена миграция 20261201000001 (расчёт по city/highway
-- и отдельная ставка смены караула). Если ограничение work_type ещё старое,
-- миграция остановится на вставке city/highway — сначала примените её.
--
-- Миграция идемпотентна: повторный запуск не создаёт дублей и даёт тот же
-- результат. Запускать целиком в SQL Editor Supabase.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 0. Контроль: все четыре машины должны быть в СВПЧ-8
-- ------------------------------------------------------------
DO $$
DECLARE
    v_cnt INT;
BEGIN
    SELECT COUNT(*) INTO v_cnt
    FROM vehicles v
    JOIN units u ON u.id = v.unit_id
    WHERE u.name = 'СВПЧ-8 по охране г.Слободзея'
      AND REPLACE(v.plate, ' ', '') IN ('МВД441', 'МВД440', 'МВД442', 'МВД444');

    IF v_cnt <> 4 THEN
        RAISE EXCEPTION 'Ожидались 4 машины СВПЧ-8 (МВД 441, 440, 442, 444), найдено: %. Миграция прервана.', v_cnt;
    END IF;
END $$;

-- ------------------------------------------------------------
-- 1. Таблица корректировок по карточкам
-- ------------------------------------------------------------
DROP TABLE IF EXISTS svpch8_norms_tmp;
CREATE TEMP TABLE svpch8_norms_tmp (
    plate     TEXT,
    work_type TEXT,
    winter    NUMERIC,
    summer    NUMERIC,
    unit      TEXT
);

INSERT INTO svpch8_norms_tmp (plate, work_type, winter, summer, unit) VALUES
    -- МВД 441: 0,4782 л/км; насос 0,420; без насоса 0,160
    ('МВД441', 'mileage',  47.8200, 44.8300, 'л/100км'),
    ('МВД441', 'city',     47.8200, 44.8300, 'л/100км'),
    ('МВД441', 'highway',  47.8200, 44.8300, 'л/100км'),
    ('МВД441', 'pump',      0.4200,  0.4200, 'л/мин'),
    ('МВД441', 'no_pump',   0.1600,  0.1600, 'л/мин'),
    ('МВД441', 'shift',     0.1600,  0.1600, 'л/мин'),

    -- МВД 440: 0,3416 л/км; насос 0,200; без насоса 0,150 (зима = лето)
    ('МВД440', 'mileage',  34.1600, 34.1600, 'л/100км'),
    ('МВД440', 'city',     34.1600, 34.1600, 'л/100км'),
    ('МВД440', 'highway',  34.1600, 34.1600, 'л/100км'),
    ('МВД440', 'pump',      0.2000,  0.2000, 'л/мин'),
    ('МВД440', 'no_pump',   0.1500,  0.1500, 'л/мин'),
    ('МВД440', 'shift',     0.1500,  0.1500, 'л/мин'),

    -- МВД 442: 0,4648 л/км; насос 0,330; без насоса 0,150
    ('МВД442', 'mileage',  46.4800, 43.5700, 'л/100км'),
    ('МВД442', 'city',     46.4800, 43.5700, 'л/100км'),
    ('МВД442', 'highway',  46.4800, 43.5700, 'л/100км'),
    ('МВД442', 'pump',      0.3300,  0.3300, 'л/мин'),
    ('МВД442', 'no_pump',   0.1500,  0.1500, 'л/мин'),
    ('МВД442', 'shift',     0.1500,  0.1500, 'л/мин'),

    -- МВД 444: 0,4648 л/км; насос 0,330; без насоса 0,150
    ('МВД444', 'mileage',  46.4800, 43.5700, 'л/100км'),
    ('МВД444', 'city',     46.4800, 43.5700, 'л/100км'),
    ('МВД444', 'highway',  46.4800, 43.5700, 'л/100км'),
    ('МВД444', 'pump',      0.3300,  0.3300, 'л/мин'),
    ('МВД444', 'no_pump',   0.1500,  0.1500, 'л/мин'),
    ('МВД444', 'shift',     0.1500,  0.1500, 'л/мин');

-- ------------------------------------------------------------
-- 2. Заводим/исправляем нормы по обоим приказам 2026 года
-- ------------------------------------------------------------
INSERT INTO fuel_norms (order_id, vehicle_id, work_type, norm, unit)
SELECT o.id,
       v.id,
       n.work_type,
       CASE WHEN o.season = 'winter' THEN n.winter ELSE n.summer END,
       n.unit
FROM svpch8_norms_tmp n
JOIN vehicles v
  ON REPLACE(v.plate, ' ', '') = n.plate
JOIN units u
  ON u.id = v.unit_id
 AND u.name = 'СВПЧ-8 по охране г.Слободзея'
JOIN fuel_orders o
  ON o.season IN ('winter', 'summer')
 AND o.valid_from <= DATE '2026-12-31'
 AND (o.valid_to IS NULL OR o.valid_to >= DATE '2026-01-01')
ON CONFLICT (order_id, vehicle_id, work_type)
DO UPDATE SET norm = EXCLUDED.norm, unit = EXCLUDED.unit;

-- ------------------------------------------------------------
-- 3. Остальным машинам СВПЧ-8, у которых нет city/highway,
--    переносим старую единую норму mileage (не перетирая существующие)
-- ------------------------------------------------------------
INSERT INTO fuel_norms (order_id, vehicle_id, work_type, norm, unit)
SELECT fn.order_id, fn.vehicle_id, 'city', fn.norm, fn.unit
FROM fuel_norms fn
JOIN vehicles v ON v.id = fn.vehicle_id
JOIN units u    ON u.id = v.unit_id
WHERE u.name = 'СВПЧ-8 по охране г.Слободзея'
  AND fn.work_type = 'mileage'
ON CONFLICT (order_id, vehicle_id, work_type) DO NOTHING;

INSERT INTO fuel_norms (order_id, vehicle_id, work_type, norm, unit)
SELECT fn.order_id, fn.vehicle_id, 'highway', fn.norm, fn.unit
FROM fuel_norms fn
JOIN vehicles v ON v.id = fn.vehicle_id
JOIN units u    ON u.id = v.unit_id
WHERE u.name = 'СВПЧ-8 по охране г.Слободзея'
  AND fn.work_type = 'mileage'
ON CONFLICT (order_id, vehicle_id, work_type) DO NOTHING;

-- ------------------------------------------------------------
-- 4. Пересчёт выездов четырёх машин
--    UPDATE триггер пересчитывает расход и пересобирает цепочку остатков.
--    Ручные значения (fuel_start_manual, fuel_left_manual,
--    fuel_used_manual) не трогаем.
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
        WHERE u.name = 'СВПЧ-8 по охране г.Слободзея'
          AND REPLACE(v.plate, ' ', '') IN ('МВД441', 'МВД440', 'МВД442', 'МВД444')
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
-- 5. Синхронизация месячных остатков
-- ------------------------------------------------------------
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT v.id AS vehicle_id,
               (SELECT MIN(t.trip_date) FROM trips t WHERE t.vehicle_id = v.id) AS first_trip
        FROM vehicles v
        JOIN units u ON u.id = v.unit_id
        WHERE u.name = 'СВПЧ-8 по охране г.Слободзея'
          AND REPLACE(v.plate, ' ', '') IN ('МВД441', 'МВД440', 'МВД442', 'МВД444')
    LOOP
        IF r.first_trip IS NOT NULL THEN
            PERFORM sync_vehicle_month_openings(r.vehicle_id, r.first_trip);
        END IF;
    END LOOP;
END $$;

DROP TABLE IF EXISTS svpch8_norms_tmp;

COMMIT;

-- ============================================================
-- ПРОВЕРКА
-- В SQL Editor показывается результат только последнего SELECT,
-- поэтому проверочные запросы запускайте по очереди.
-- ============================================================

-- Проверка 1. Все нормы четырёх машин после исправления
SELECT v.plate,
       o.season,
       fn.work_type,
       fn.norm,
       fn.unit
FROM fuel_norms fn
JOIN vehicles v    ON v.id = fn.vehicle_id
JOIN units u       ON u.id = v.unit_id
JOIN fuel_orders o ON o.id = fn.order_id
WHERE u.name = 'СВПЧ-8 по охране г.Слободзея'
  AND REPLACE(v.plate, ' ', '') IN ('МВД441', 'МВД440', 'МВД442', 'МВД444')
  AND o.valid_from <= DATE '2026-12-31'
  AND (o.valid_to IS NULL OR o.valid_to >= DATE '2026-01-01')
ORDER BY v.plate, o.season DESC, fn.work_type;

-- Проверка 2. Выезды с пересчитанным расходом и остатками
SELECT v.plate,
       t.trip_date,
       t.work_description,
       t.city_km,
       t.highway_km,
       t.pump_min,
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
WHERE u.name = 'СВПЧ-8 по охране г.Слободзея'
  AND REPLACE(v.plate, ' ', '') IN ('МВД441', 'МВД440', 'МВД442', 'МВД444')
ORDER BY v.plate, t.trip_date, t.created_at, t.id;

-- Проверка 3 (справочная). Все машины СВПЧ-8: какие нормы у них есть.
-- SELECT v.plate, v.brand, o.season, fn.work_type, fn.norm, fn.unit
-- FROM fuel_norms fn
-- JOIN vehicles v    ON v.id = fn.vehicle_id
-- JOIN units u       ON u.id = v.unit_id
-- JOIN fuel_orders o ON o.id = fn.order_id
-- WHERE u.name = 'СВПЧ-8 по охране г.Слободзея'
-- ORDER BY v.plate, o.season, fn.work_type;
