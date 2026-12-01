-- ============================================================
-- Добавление отсутствующего автомобиля СВПЧ-1: АЛ-32 YT32 HOWO T7H FAW
-- Источник: «Нормы расхода ГСМ (с 01.01.2026) для СВПЧ-1 по охране г. Тирасполь», строка 11.
-- В документе нет госномера, вида топлива и минут смены: госномер временный, топливо ДТ (уточнить).
-- Норма «без насоса» в документе не указана («-»), поэтому не вносится.
-- Загородный цикл: в документе у этой строки значения идут в порядке 27,9 / 26,33 под заголовком «лето, зима»,
-- но по смыслу (зимой больше) и по соотношению с городским циклом 30,15 / 28,58 это зима 27,9 и лето 26,33. Проверить.
-- ============================================================
INSERT INTO vehicles (unit_id, brand, vehicle_type, plate, fuel_type, initial_fuel, notes)
SELECT u.id, 'АЛ-32 YT32 HOWO T7H FAW', '', 'HOWO (госномер уточнить)', 'ДТ', 0,
       'Добавлено из норм СВПЧ-1 (строка 11). Госномер и вид топлива уточнить.'
FROM units u WHERE u.name LIKE 'СВПЧ-1 %'
ON CONFLICT (unit_id, plate) DO NOTHING;

INSERT INTO fuel_norms (order_id, vehicle_id, work_type, norm, unit)
SELECT o.id, v.id, n.work_type,
       CASE WHEN o.season = 'winter' THEN n.winter ELSE n.summer END, n.unit
FROM vehicles v
JOIN units u ON u.id = v.unit_id AND u.name LIKE 'СВПЧ-1 %'
JOIN fuel_orders o ON o.valid_from <= DATE '2026-12-31' AND o.valid_to >= DATE '2026-01-01'
CROSS JOIN (VALUES
    ('city',    30.15, 28.58, 'л/100км'),
    ('highway', 27.90, 26.33, 'л/100км'),
    ('pump',     0.15,  0.15, 'л/мин')
) AS n(work_type, winter, summer, unit)
WHERE v.plate = 'HOWO (госномер уточнить)'
ON CONFLICT (order_id, vehicle_id, work_type) DO NOTHING;
