-- ============================================================
-- Смена караула: по умолчанию — норма работы без насоса.
--
-- В базе у части машин ставка смены хранится как 'л/смена'
-- (0,45 / 0,60 / 0,75 / 0,50) — это пересчитанный итог «ставка ×
-- типовые минуты», занесённый ранее через интерфейс. Фиксированная
-- сумма верна только при стандартной длительности смены, поэтому:
--
--   * ставки 'л/смена' удаляются — минуты смены начинают считаться
--     по норме 'no_pump' (л/мин), как требует методика по умолчанию;
--   * ставки 'л/мин' из эксплуатационных карточек (0,11 / 0,15 /
--     0,10 / 0,12 / 0,16) сохраняются — для них расчёт и так идёт
--     по минутам;
--   * машинам, у которых после удаления не осталось ни 'shift', ни
--     'no_pump', норма 'no_pump' ставится 0,15 л/мин (стандартная
--     ставка работы без насоса) — иначе минуты смены давали бы 0 л.
--
-- Применять после 20261215000002_missing_rpc_functions.sql.
-- Все выезды 2026 года пересчитываются.
-- ============================================================

-- 1. Убираем фиксированные ставки «за смену».
DELETE FROM fuel_norms
WHERE work_type = 'shift' AND unit = 'л/смена';

-- 2. Гарантируем запасную норму 'no_pump' тем, у кого её нет,
--    но кто реально выезжал со сменой караула в 2026 году.
INSERT INTO fuel_norms (order_id, vehicle_id, work_type, norm, unit)
SELECT o.id, v.id, 'no_pump', 0.15, 'л/мин'
FROM vehicles v
JOIN fuel_orders o ON o.order_number LIKE '2026-%номер приказа уточнить%'
WHERE v.is_active
  AND EXISTS (
    SELECT 1 FROM trips t
    WHERE t.vehicle_id = v.id
      AND t.trip_date >= DATE '2026-01-01'
      AND COALESCE(t.shift_duty_min, 0) > 0
  )
  AND NOT EXISTS (
    SELECT 1 FROM fuel_norms fn
    WHERE fn.order_id = o.id AND fn.vehicle_id = v.id
      AND fn.work_type IN ('shift', 'no_pump')
  )
ON CONFLICT (order_id, vehicle_id, work_type)
DO UPDATE SET norm = EXCLUDED.norm, unit = EXCLUDED.unit;

-- 3. Пересчёт всех выездов 2026 года по затронутым машинам.
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT DISTINCT v.id
    FROM vehicles v
    JOIN trips t ON t.vehicle_id = v.id
    WHERE t.trip_date >= DATE '2026-01-01'
  LOOP
    PERFORM recalculate_vehicle_trips_from(r.id, DATE '2026-01-01');
  END LOOP;
END $$;

-- 4. Контроль (результат последнего запроса): машины, где минуты
--    смены караула всё ещё не дадут расхода — нет ни ставки смены,
--    ни нормы «без насоса». В норме список пуст.
SELECT v.plate,
       count(t.id) AS shift_trips_2026
FROM vehicles v
JOIN trips t ON t.vehicle_id = v.id
WHERE t.trip_date >= DATE '2026-01-01'
  AND COALESCE(t.shift_duty_min, 0) > 0
  AND NOT EXISTS (
    SELECT 1 FROM fuel_norms fn
    WHERE fn.vehicle_id = v.id
      AND fn.work_type IN ('shift', 'no_pump')
      AND fn.order_id = (SELECT o.id FROM fuel_orders o
                         WHERE o.order_number LIKE '2026-%номер приказа уточнить%'
                         LIMIT 1)
  )
GROUP BY v.plate
ORDER BY v.plate;
