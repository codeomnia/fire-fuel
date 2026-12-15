-- ============================================================
-- Исправление данных за декабрь 2026:
--   1) битые строки с отрицательным остатком (А 798 ЕО, МВД 429,
--      МВД 441) — внесены до миграций, триггер их не пересчитывал;
--   2) отсутствующие записи месячного учёта за декабрь — создаются
--      по фактическому fuel_start первого выезда месяца.
--
-- Применять после 20261214000001_norms_2026_official_sheet.sql.
-- НЕ трогает: МВД 440 (расхождение 136,02 против 117,07 требует
-- сверки с бумажной карточкой) и копеечные расхождения ±0,01–0,05.
-- ============================================================

-- ---------- 1. Битые строки ----------

-- Пересчёт и исправление цепочек в правильном порядке:
--   шаг 1 — пересчитать цепочки, пока ручные отметки ещё на месте
--           (это оживит первые выезды от месячного учёта);
--   шаг 2 — снять прибитый fuel_start_manual = 0 у второго выезда
--           А 798 ЕО (к этому моменту предыдущий остаток уже 162,67);
--   шаг 3 — финальный пересчёт цепочки А 798 ЕО.
DO $$
DECLARE r RECORD; v_neg int;
BEGIN
  FOR r IN
    SELECT DISTINCT v.id
    FROM vehicles v
    WHERE REPLACE(v.plate, ' ', '') IN ('А798ЕО', 'МВД429', 'МВД441')
  LOOP
    PERFORM recalculate_vehicle_trips_from(r.id, DATE '2026-12-01');
  END LOOP;

  UPDATE trips t
  SET fuel_start_manual = FALSE, fuel_start = NULL
  FROM vehicles v
  WHERE v.id = t.vehicle_id
    AND REPLACE(v.plate, ' ', '') = 'А798ЕО'
    AND t.trip_date = DATE '2026-12-04'
    AND t.fuel_start_manual;

  FOR r IN
    SELECT v.id FROM vehicles v
    WHERE REPLACE(v.plate, ' ', '') = 'А798ЕО'
  LOOP
    PERFORM recalculate_vehicle_trips_from(r.id, DATE '2026-12-01');
  END LOOP;

  SELECT count(*) INTO v_neg FROM trips WHERE fuel_left < 0;
  IF v_neg > 0 THEN
    RAISE EXCEPTION 'После пересчёта остались выезды с отрицательным остатком: %', v_neg;
  END IF;
END $$;

-- ---------- 2. Декабрьский месячный учёт по фактическим началам ----------
-- Без временных таблиц: SQL Editor может выполнять стейтменты
-- в разных соединениях, TEMP-таблица до следующего запроса не доживает.

INSERT INTO vehicle_monthly_balances (vehicle_id, month_start, opening_fuel, opening_fuel_manual)
SELECT v.id, DATE '2026-12-01', s.opening_fuel, TRUE
FROM (VALUES
  ('МВД402', 127.20),
  ('МВД416',  82.20),
  ('МВД441', 119.25),
  ('МВД442', 117.73),
  ('МВД445', 126.60),
  ('МВД447',  30.20),
  ('МВД461', 114.60),
  ('МВД462',  31.50),
  ('МВД463',  94.70),
  ('МВД472', 107.30),
  ('МВД474',  78.80),
  ('Т015КХ',   4.30)
) AS s(plate_key, opening_fuel)
JOIN vehicles v ON REPLACE(v.plate, ' ', '') = s.plate_key
ON CONFLICT (vehicle_id, month_start)
DO UPDATE SET opening_fuel = EXCLUDED.opening_fuel, opening_fuel_manual = TRUE;

-- Контроль: у машин из списка декабрьский учёт теперь совпадает
-- с началом цепочки выездов.
DO $$
DECLARE v_bad text;
BEGIN
  SELECT string_agg(v.plate, ', ') INTO v_bad
  FROM vehicles v
  JOIN vehicle_monthly_balances b
       ON b.vehicle_id = v.id AND b.month_start = DATE '2026-12-01'
  JOIN LATERAL (
    SELECT t.fuel_start FROM trips t
    WHERE t.vehicle_id = v.id AND t.trip_date >= DATE '2026-12-01'
    ORDER BY t.trip_date, t.created_at, t.id LIMIT 1
  ) ft ON TRUE
  WHERE b.opening_fuel_manual
    AND b.opening_fuel IS DISTINCT FROM ft.fuel_start
    AND REPLACE(v.plate, ' ', '') IN
        ('МВД402','МВД416','МВД441','МВД442','МВД445','МВД447',
         'МВД461','МВД462','МВД463','МВД472','МВД474','Т015КХ');
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'Месячный учёт не совпал с первым выездом: %', v_bad;
  END IF;
END $$;
