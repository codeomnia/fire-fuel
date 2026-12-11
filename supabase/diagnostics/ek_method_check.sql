-- ============================================================
-- Диагностика методики расчёта топлива (эксплуатационная карточка)
--
-- Запускать в Supabase → SQL Editor после миграции
-- 20261210000001_ek_method_no_rounding.sql. SQL Editor показывает
-- результат только последнего запроса, поэтому выполняйте блоки по одному.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Типы колонок: расход должен быть с 6 знаками, остатки — с 2.
-- ------------------------------------------------------------
SELECT column_name, data_type, numeric_precision, numeric_scale
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'trips'
  AND column_name IN ('fuel_used', 'fuel_start', 'fuel_left', 'fuel_left_calculated')
ORDER BY column_name;

-- ------------------------------------------------------------
-- 2. Нормы СВПЧ-1 на 2026 год: пробег, насос, без насоса, смена.
--    Ожидаемые ставки из карточек:
--      МВД411 — пробег 30,59; насос 0,20; смена 0,11
--      МВД414 — пробег 46,00; насос 0,25; без насоса 0,15; смена 0,15
--      МВД417 — пробег 47,72; насос 0,33; смена 0,15
--      МВД418 — пробег 56,35; насос 0,25; смена 0,15
-- ------------------------------------------------------------
SELECT v.plate,
       o.season,
       fn.work_type,
       fn.norm,
       fn.unit
FROM fuel_norms fn
JOIN vehicles v ON v.id = fn.vehicle_id
JOIN units u ON u.id = v.unit_id
JOIN fuel_orders o ON o.id = fn.order_id
WHERE u.name LIKE 'СВПЧ-1 %'
  AND o.valid_from <= DATE '2026-12-31'
  AND (o.valid_to IS NULL OR o.valid_to >= DATE '2026-01-01')
ORDER BY v.plate, o.season DESC, fn.work_type;

-- ------------------------------------------------------------
-- 3. Контрольный расчёт по МВД411 (эталон из книги «СВПЧ - 1 топливо.xlsx»):
--      смена караула 5 мин  → 0,5500 л
--      пробег 12 км         → 3,6708 л
--      пробег 16 км         → 4,8944 л
-- ------------------------------------------------------------
WITH p AS (
    SELECT id FROM vehicles WHERE REPLACE(plate, ' ', '') = 'МВД411' LIMIT 1
)
SELECT 'смена караула 5 мин' AS case_name,
       (SELECT fuel_used FROM calculate_fuel_used((SELECT id FROM p), DATE '2026-12-01', 0, 0, 0, 0, 5, NULL)) AS got,
       0.5500::numeric AS expected
UNION ALL
SELECT 'пробег 12 км',
       (SELECT fuel_used FROM calculate_fuel_used((SELECT id FROM p), DATE '2026-12-07', 12, 0, 0, 0, 0, NULL)),
       3.6708::numeric
UNION ALL
SELECT 'пробег 16 км',
       (SELECT fuel_used FROM calculate_fuel_used((SELECT id FROM p), DATE '2026-12-07', 16, 0, 0, 0, 0, NULL)),
       4.8944::numeric;

-- ------------------------------------------------------------
-- 4. Выезды, где сохранённый расход не совпадает с расчётом по нормам
--    (ручные корректировки расхода пропускаются — у них своя причина).
--    В норме результат пустой.
-- ------------------------------------------------------------
SELECT v.plate,
       t.trip_date,
       t.work_description,
       t.fuel_used AS stored_used,
       c.fuel_used AS calculated_used,
       t.fuel_used_manual
FROM trips t
JOIN vehicles v ON v.id = t.vehicle_id
CROSS JOIN LATERAL calculate_fuel_used(
    t.vehicle_id, t.trip_date, t.city_km, t.highway_km,
    t.pump_min, t.no_pump_min, t.shift_duty_min, t.season_override
) c
WHERE t.fuel_used_manual = FALSE
  AND ABS(COALESCE(t.fuel_used, 0) - COALESCE(c.fuel_used, 0)) > 0.000001
ORDER BY v.plate, t.trip_date, t.created_at
LIMIT 200;

-- ------------------------------------------------------------
-- 5. Выезды, где остаток не равен «начало + заправлено − расход» (до сотых).
--    После миграции результат должен быть пустым.
-- ------------------------------------------------------------
SELECT v.plate,
       t.trip_date,
       t.fuel_start,
       t.fuel_filled,
       t.fuel_used,
       t.fuel_left,
       ROUND(t.fuel_start + COALESCE(t.fuel_filled, 0) - COALESCE(t.fuel_used, 0), 2) AS control_left
FROM trips t
JOIN vehicles v ON v.id = t.vehicle_id
WHERE t.fuel_left_manual = FALSE
  AND t.fuel_left IS DISTINCT FROM
      ROUND(t.fuel_start + COALESCE(t.fuel_filled, 0) - COALESCE(t.fuel_used, 0), 2)
ORDER BY v.plate, t.trip_date
LIMIT 200;

-- ------------------------------------------------------------
-- 6. Итоги месяца по машинам: начало, заправлено, израсходовано, остаток.
--    Разница «начало − расход» и последний остаток может составлять 0,01 л:
--    в карточке остаток округляется до сотых в каждой строке.
--    Замените дату месяца при необходимости.
-- ------------------------------------------------------------
WITH params AS (SELECT DATE '2026-12-01' AS month_start),
month_trips AS (
    SELECT t.*, row_number() OVER (
        PARTITION BY t.vehicle_id ORDER BY t.trip_date DESC, t.created_at DESC, t.id DESC
    ) AS rn
    FROM trips t, params p
    WHERE t.trip_date >= p.month_start
      AND t.trip_date < (p.month_start + INTERVAL '1 month')
)
SELECT v.plate,
       COALESCE(b.opening_fuel, 0) AS opening_fuel,
       COALESCE(SUM(mt.fuel_filled), 0) AS filled_total,
       COALESCE(SUM(mt.fuel_used), 0) AS used_total,
       MAX(CASE WHEN mt.rn = 1 THEN mt.fuel_left END) AS closing_fuel,
       ROUND(COALESCE(b.opening_fuel, 0) + COALESCE(SUM(mt.fuel_filled), 0)
             - COALESCE(SUM(mt.fuel_used), 0), 2) AS control_closing
FROM vehicles v
CROSS JOIN params p
LEFT JOIN vehicle_monthly_balances b
       ON b.vehicle_id = v.id AND b.month_start = p.month_start
LEFT JOIN month_trips mt ON mt.vehicle_id = v.id
JOIN units u ON u.id = v.unit_id
WHERE v.is_active = TRUE
GROUP BY v.plate, b.opening_fuel
ORDER BY v.plate;
