-- ============================================================
-- Исправление цепочки спидометра МВД 421 (СВПЧ-2, SCANIA-94D260)
-- за декабрь 2026 года.
--
-- Причина расхождения: на 01.12.2026 в месячном учёте сохранено
-- начало месяца 217 009 км, но выезды месяца были заведены
-- (в т.ч. задним числом) от ошибочного значения 217 709 км
-- (+700 км), причём с 14.12.2026 в цепочке появилась дробная
-- часть .133. Изменение начала месяца пересчитывает топливо,
-- но не пересчитывает показания спидометра уже созданных выездов.
--
-- Исправление: пересобираем odometer_start/odometer всех выездов
-- декабря 2026 от opening_odometer = 217 009 по расстояниям
-- (distance) в порядке trip_date, created_at, id.
--
-- Фактические данные уже исправлены 21.12.2026 через API;
-- этот файл фиксирует исправление в истории миграций и безопасен
-- при повторном применении (результат тот же).
-- Применять после 20261216000001_shift_duty_default_no_pump.sql.
-- ============================================================

BEGIN;

DO $$
DECLARE
    v_vehicle_id UUID;
    v_opening NUMERIC(12,1);
    v_running NUMERIC(12,1);
    r RECORD;
    v_new_odo NUMERIC(12,1);
BEGIN
    SELECT v.id INTO v_vehicle_id
    FROM public.vehicles v
    JOIN public.units u ON u.id = v.unit_id
    WHERE v.plate = 'МВД 421'
      AND u.name LIKE 'СВПЧ-2 %'
    LIMIT 1;

    IF v_vehicle_id IS NULL THEN
        RAISE EXCEPTION 'Автомобиль МВД 421 в СВПЧ-2 не найден';
    END IF;

    SELECT b.opening_odometer INTO v_opening
    FROM public.vehicle_monthly_balances b
    WHERE b.vehicle_id = v_vehicle_id
      AND b.month_start = DATE '2026-12-01';

    IF v_opening IS NULL THEN
        RAISE EXCEPTION 'Не найдена запись месячного учёта МВД 421 на 01.12.2026';
    END IF;

    v_running := v_opening;

    FOR r IN
        SELECT t.id, COALESCE(t.distance, 0) AS distance
        FROM public.trips t
        WHERE t.vehicle_id = v_vehicle_id
          AND t.trip_date >= DATE '2026-12-01'
          AND t.trip_date < DATE '2027-01-01'
        ORDER BY t.trip_date, t.created_at, t.id
    LOOP
        v_new_odo := v_running + r.distance;
        UPDATE public.trips
        SET odometer_start = v_running,
            odometer = v_new_odo
        WHERE id = r.id
          AND (odometer_start IS DISTINCT FROM v_running OR odometer IS DISTINCT FROM v_new_odo);
        v_running := v_new_odo;
    END LOOP;
END $$;

COMMIT;

-- Контроль: ожидается одна строка
-- opening_odometer = 217009, closing_odometer = 217082, km_total = 73.
SELECT b.opening_odometer,
       b.opening_odometer + COALESCE(SUM(t.distance), 0) AS closing_odometer,
       COALESCE(SUM(t.distance), 0) AS km_total,
       MIN(t.odometer_start) AS first_trip_start,
       MAX(t.odometer) AS last_trip_odo
FROM public.vehicles v
JOIN public.units u ON u.id = v.unit_id
JOIN public.vehicle_monthly_balances b
  ON b.vehicle_id = v.id AND b.month_start = DATE '2026-12-01'
JOIN public.trips t
  ON t.vehicle_id = v.id AND t.trip_date >= DATE '2026-12-01' AND t.trip_date < DATE '2027-01-01'
WHERE v.plate = 'МВД 421' AND u.name LIKE 'СВПЧ-2 %'
GROUP BY b.opening_odometer;
