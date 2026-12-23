-- ============================================================
-- Остаток топлива: округление до сотых на каждом шаге, как в ЭК
--
-- Расход выезда (fuel_used) остаётся точным, без округления:
--   12 км × 0,3059 = 3,6708 л.
-- Остаток в баке считается по формуле эксплуатационной карточки:
--   K = ROUND(K_prev + ROUND(заправлено, 2) − ROUND(расход, 2), 2)
-- и хранится с точностью до сотых, чтобы на экране и в выгрузках
-- выполнялась видимая арифметика: 107,96 − 4,98 = 102,98 л.
-- Заправка и расход в формуле остатка берутся такими же, как они
-- показываются (до сотых), поэтому строка всегда сходится при
-- точности 0,00. Итог месяца по расходу считается по точным fuel_used.
--
-- Ручные остатки (fuel_left_manual) сохраняются как введены.
-- Типы колонок остаются NUMERIC без фиксированного масштаба.
-- Миграция идемпотентна: повторное применение не меняет результат.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Триггер выезда: остаток до сотых на каждом шаге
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

    -- Остаток как в эксплуатационной карточке: до сотых на каждом шаге,
    -- заправка и расход участвуют в нём округлёнными до сотых.
    v_calc_left := ROUND(
        COALESCE(v_prev, 0)
        + ROUND(COALESCE(NEW.fuel_filled, 0), 2)
        - ROUND(COALESCE(NEW.fuel_used, 0), 2),
        2
    );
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
-- 2. Пересчёт всей цепочки выездов по округлению до сотых
--    Обновление первого выезда машины запускает цепной пересчёт
--    (триггер trips_recalculate_after_change).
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
-- 3. Самопроверка: автоматические остатки совпадают с формулой
--    ROUND(K_prev + ROUND(заправлено, 2) − ROUND(расход, 2), 2)
--    и с видимой арифметикой при точности 0,00.
-- ------------------------------------------------------------
DO $$
DECLARE
    v_bad INT;
    v_bad_disp INT;
BEGIN
    SELECT COUNT(*) INTO v_bad
    FROM trips t
    WHERE t.fuel_left_manual = FALSE
      AND t.fuel_left IS DISTINCT FROM
          ROUND(t.fuel_start + ROUND(COALESCE(t.fuel_filled, 0), 2) - ROUND(COALESCE(t.fuel_used, 0), 2), 2);
    IF v_bad > 0 THEN
        RAISE EXCEPTION 'Остаток не совпадает с расчётом до сотых в % строках', v_bad;
    END IF;

    SELECT COUNT(*) INTO v_bad_disp
    FROM trips t
    WHERE t.fuel_left_manual = FALSE
      AND t.fuel_left IS DISTINCT FROM
          ROUND(ROUND(t.fuel_start, 2) + ROUND(COALESCE(t.fuel_filled, 0), 2) - ROUND(COALESCE(t.fuel_used, 0), 2), 2);
    IF v_bad_disp > 0 THEN
        RAISE EXCEPTION 'Видимая арифметика остатка не сходится в % строках', v_bad_disp;
    END IF;
END;
$$;

COMMIT;

-- ============================================================
-- Проверка после применения:
--
-- 1. Остатки не должны расходиться с формулой (пустой результат):
-- SELECT v.plate, t.trip_date, t.fuel_start, t.fuel_filled, t.fuel_used, t.fuel_left
-- FROM trips t JOIN vehicles v ON v.id = t.vehicle_id
-- WHERE t.fuel_left_manual = FALSE
--   AND t.fuel_left IS DISTINCT FROM
--       ROUND(t.fuel_start + ROUND(COALESCE(t.fuel_filled, 0), 2) - ROUND(COALESCE(t.fuel_used, 0), 2), 2)
-- ORDER BY v.plate, t.trip_date, t.created_at;
-- ============================================================
