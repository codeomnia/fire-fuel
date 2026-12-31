-- ============================================================
-- Остаток топлива — строго по формуле эксплуатационной карточки:
--   расход выезда J = D*0.2812 + E*0.15 + F*0.12 + G*0.12 (точный, без ROUND);
--   остаток K = ROUND(K_prev + I − J, 2) — округляется только остаток;
--   итоги месяца: SUM(I) и SUM(J) по точным значениям строк.
--
-- Предыдущая миграция 20261223000001 дополнительно округляла заправку и
-- расход до сотых перед вычитанием:
--   K = ROUND(K_prev + ROUND(заправлено, 2) − ROUND(расход, 2), 2)
-- Из-за этого в части строк остаток расходился с бумажной карточкой на
-- 0,01–0,04 л (МВД 421, МВД 474, А 798 ЕО). Теперь формула совпадает
-- с эксплуатационной карточкой: ROUND(K_prev + заправлено − израсходовано, 2).
--
-- Расход выезда (fuel_used) по-прежнему хранится точным.
-- Ручные остатки (fuel_left_manual) и ручные начала (fuel_start_manual)
-- сохраняются как введены.
-- Применять после 20261223000001. Миграция идемпотентна.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Триггер выезда: остаток как в эксплуатационной карточке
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

    -- Как в эксплуатационной карточке: K = ROUND(K_prev + I − J, 2).
    -- Заправка и расход участвуют точными, округляется только остаток.
    v_calc_left := ROUND(
        COALESCE(v_prev, 0)
        + COALESCE(NEW.fuel_filled, 0)
        - COALESCE(NEW.fuel_used, 0),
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
-- 2. Пересчёт всей цепочки выездов по формуле эксплуатационной карточки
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
--    ROUND(K_prev + заправлено − израсходовано, 2)
-- ------------------------------------------------------------
DO $$
DECLARE
    v_bad INT;
BEGIN
    SELECT COUNT(*) INTO v_bad
    FROM trips t
    WHERE t.fuel_left_manual = FALSE
      AND t.fuel_left IS DISTINCT FROM
          ROUND(t.fuel_start + COALESCE(t.fuel_filled, 0) - COALESCE(t.fuel_used, 0), 2);
    IF v_bad > 0 THEN
        RAISE EXCEPTION 'Остаток не совпадает с формулой эксплуатационной карточки в % строках', v_bad;
    END IF;
END;
$$;

COMMIT;

-- ============================================================
-- Проверка после применения (пустой результат):
--
-- SELECT v.plate, t.trip_date, t.fuel_start, t.fuel_filled, t.fuel_used, t.fuel_left
-- FROM trips t JOIN vehicles v ON v.id = t.vehicle_id
-- WHERE t.fuel_left_manual = FALSE
--   AND t.fuel_left IS DISTINCT FROM
--       ROUND(t.fuel_start + COALESCE(t.fuel_filled, 0) - COALESCE(t.fuel_used, 0), 2)
-- ORDER BY v.plate, t.trip_date, t.created_at;
-- ============================================================
