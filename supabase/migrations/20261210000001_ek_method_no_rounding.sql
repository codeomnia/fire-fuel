-- ============================================================
-- Методика расчёта эксплуатационной карточки (ЭК) — без лишних округлений
--
-- Эталон — книга «СВПЧ - 1 топливо.xlsx», лист «МВД411»:
--   J (фактически израсходовано) = D*0,3059 + E*0,2 + G*0,11   — БЕЗ округления (3,6708)
--   K (остаток в баке)           = ROUND(K_prev - J + I, 2)    — до сотых на каждом шаге
--   H (спидометр)                = H_prev + D
--   Итог декабря: 137,36 - 22,754 = 114,606, но карточка показывает 114,62 —
--   именно потому, что остаток округляется до сотых в каждой строке.
--
-- Что было не так в базе:
--   1) миграция 20261205000002 перевела расход и остаток на тысячные
--      (NUMERIC(10,3), ROUND(...,3)). Цепочка давала 114,607 вместо 114,62,
--      итог расхода 22,753 вместо 22,754 — отсюда расхождения с карточкой;
--   2) fuel_used хранился с 3 знаками, хотя в карточке расход не округляется
--      (12 км × 0,3059 = 3,6708, а не 3,671);
--   3) расчёт брал только нормы 'city'/'highway'. У большинства машин
--      (СВПЧ-1, СВПЧ-7, СВПЧ-9, ОВПП) в базе есть только 'mileage',
--      поэтому пробег списывался как 0 л;
--   4) у машин СВПЧ-1 не было норм 'pump'/'no_pump', хотя в карточках
--      они есть (МВД411: 0,2 л/мин с насосом; МВД414: 0,25 и 0,15 и т. д.).
--
-- Что делает миграция:
--   * fuel_used — NUMERIC(12,6): расход хранится точно, без округления;
--   * остаток, начало остатка и расчётный остаток — NUMERIC(10,2):
--     округление до сотых, как в карточке ЭК;
--   * calculate_fuel_used — без ROUND; норма пробега: 'city', иначе
--     'mileage'; для загородного пробега — 'highway', иначе 'city'/'mileage'
--     (в карточках отдельной загородной нормы нет);
--   * триггер выезда — остаток ROUND(...,2) на каждом шаге;
--   * нормы насоса/без насоса для СВПЧ-1 — из формул карточек;
--   * пересчёт всех выездов и месячных остатков.
--
-- Миграция идемпотентна: её можно применять повторно.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Точность хранения
--    Расход — точный (4–6 знаков), остатки — копейки (2 знака).
--    Представление журнала зависит от типов колонок trips, поэтому его
--    нужно снять и создать заново — иначе PostgreSQL не даст изменить тип.
--
--    Блок ADD COLUMN IF NOT EXISTS — страховка для базы, где миграции
--    применялись не полностью (city_km/highway_km, fuel_start и т. п.).
-- ------------------------------------------------------------
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS city_km NUMERIC(10,1) NOT NULL DEFAULT 0;
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS highway_km NUMERIC(10,1) NOT NULL DEFAULT 0;
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS fuel_start NUMERIC(10,2);
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS fuel_start_manual BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS odometer_start NUMERIC(12,1);
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS fuel_left_manual BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS fuel_left_calculated NUMERIC(10,2);

-- Исторические строки, где пробег лежит только в distance: переносим его
-- в city_km. Если distance — генерируемая колонка, при нулевых city/highway
-- она тоже равна нулю, поэтому условие distance > 0 её не затрагивает.
-- Триггеры на время переноса отключаем: иначе старая методика пересчитает
-- расход и остатки до того, как будут заменены функции и нормы.
ALTER TABLE public.trips DISABLE TRIGGER USER;

UPDATE public.trips
   SET city_km = distance
 WHERE COALESCE(city_km, 0) = 0
   AND COALESCE(highway_km, 0) = 0
   AND distance > 0;

ALTER TABLE public.trips ENABLE TRIGGER USER;

DROP VIEW IF EXISTS public.v_trips_detailed;

ALTER TABLE public.trips
    ALTER COLUMN fuel_used TYPE NUMERIC(12,6),
    ALTER COLUMN fuel_start TYPE NUMERIC(10,2),
    ALTER COLUMN fuel_left TYPE NUMERIC(10,2),
    ALTER COLUMN fuel_left_calculated TYPE NUMERIC(10,2);

-- Контрольный остаток на 1-е число — тоже копейки, иначе введённые
-- 137,365 л дадут в расчёте 137,37 л и разойдутся с шапкой карточки.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'vehicle_monthly_balances'
          AND column_name = 'opening_fuel'
    ) THEN
        EXECUTE 'ALTER TABLE public.vehicle_monthly_balances '
             || 'ALTER COLUMN opening_fuel TYPE NUMERIC(10,2)';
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
-- 2. Расчёт расхода: без округления, с запасной нормой 'mileage'
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION calculate_fuel_used(
    p_vehicle_id UUID, p_trip_date DATE, p_city_km NUMERIC, p_highway_km NUMERIC,
    p_pump_min NUMERIC, p_no_pump_min NUMERIC, p_shift_min NUMERIC, p_season TEXT DEFAULT NULL
)
RETURNS TABLE (fuel_used NUMERIC, order_id UUID, season TEXT)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
DECLARE
    v_season TEXT; v_order_id UUID;
    v_norm_city NUMERIC := 0; v_norm_hw NUMERIC := 0; v_norm_pump NUMERIC := 0;
    v_norm_nopump NUMERIC := 0; v_norm_shift NUMERIC := 0; v_unit_shift TEXT;
    v_total NUMERIC := 0;
BEGIN
    IF p_season IN ('summer', 'winter') THEN
        v_season := p_season;
    ELSE
        v_season := get_season_for_date(p_trip_date);
    END IF;

    v_order_id := get_active_fuel_order(p_trip_date, v_season);
    IF v_order_id IS NULL THEN
        v_order_id := get_active_fuel_order(p_trip_date, NULL);
        IF v_order_id IS NOT NULL THEN
            SELECT season INTO v_season FROM fuel_orders WHERE id = v_order_id;
        END IF;
    END IF;
    IF v_order_id IS NULL THEN
        RETURN QUERY SELECT 0::NUMERIC, NULL::UUID, v_season;
        RETURN;
    END IF;

    -- В карточках ЭК одна норма на километр. В базе она хранится как
    -- 'mileage' (у СВПЧ-8 и HOWO продублирована как 'city'/'highway').
    -- Поэтому: город — 'city', иначе 'mileage'; загород — 'highway',
    -- иначе 'city', иначе 'mileage'.
    SELECT
        COALESCE(NULLIF(MAX(CASE WHEN work_type = 'city'    THEN norm END), 0),
                 NULLIF(MAX(CASE WHEN work_type = 'mileage' THEN norm END), 0), 0),
        COALESCE(NULLIF(MAX(CASE WHEN work_type = 'highway' THEN norm END), 0),
                 NULLIF(MAX(CASE WHEN work_type = 'city'    THEN norm END), 0),
                 NULLIF(MAX(CASE WHEN work_type = 'mileage' THEN norm END), 0), 0),
        COALESCE(MAX(CASE WHEN work_type = 'pump'    THEN norm END), 0),
        COALESCE(MAX(CASE WHEN work_type = 'no_pump' THEN norm END), 0),
        COALESCE(MAX(CASE WHEN work_type = 'shift'   THEN norm END), 0),
        MAX(CASE WHEN work_type = 'shift' THEN unit END)
    INTO v_norm_city, v_norm_hw, v_norm_pump, v_norm_nopump, v_norm_shift, v_unit_shift
    FROM fuel_norms
    WHERE order_id = v_order_id AND vehicle_id = p_vehicle_id;

    IF v_norm_city > 0 AND COALESCE(p_city_km, 0) > 0 THEN
        v_total := v_total + p_city_km * v_norm_city / 100.0;
    END IF;
    IF v_norm_hw > 0 AND COALESCE(p_highway_km, 0) > 0 THEN
        v_total := v_total + p_highway_km * v_norm_hw / 100.0;
    END IF;
    IF v_norm_pump > 0 AND COALESCE(p_pump_min, 0) > 0 THEN
        v_total := v_total + p_pump_min * v_norm_pump;
    END IF;
    IF v_norm_nopump > 0 AND COALESCE(p_no_pump_min, 0) > 0 THEN
        v_total := v_total + p_no_pump_min * v_norm_nopump;
    END IF;

    IF COALESCE(p_shift_min, 0) > 0 THEN
        IF v_norm_shift > 0 THEN
            IF v_unit_shift = 'л/смена' THEN
                v_total := v_total + v_norm_shift;
            ELSE
                v_total := v_total + p_shift_min * v_norm_shift;
            END IF;
        ELSIF v_norm_nopump > 0 THEN
            v_total := v_total + p_shift_min * v_norm_nopump;  -- отдельной ставки смены нет
        END IF;
    END IF;

    -- Без округления: в карточке ЭК расход хранится точным (3,6708).
    RETURN QUERY SELECT v_total, v_order_id, v_season;
END;
$$;
GRANT EXECUTE ON FUNCTION calculate_fuel_used(UUID, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT) TO authenticated;

-- ------------------------------------------------------------
-- 3. Триггер выезда: остаток округляется до сотых на каждом шаге,
--    расход — точный. Порядок как в карточке ЭК.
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
    NEW.fuel_start := ROUND(v_prev, 2);

    IF NEW.odometer_start IS NOT NULL AND NEW.odometer < NEW.odometer_start THEN
        RAISE EXCEPTION 'Показания спидометра на конец (%) меньше, чем на начало (%)', NEW.odometer, NEW.odometer_start;
    END IF;

    -- K = ROUND(K_prev - J + I, 2) — как в эксплуатационной карточке.
    v_calc_left := ROUND(v_prev + COALESCE(NEW.fuel_filled, 0) - COALESCE(NEW.fuel_used, 0), 2);
    NEW.fuel_left_calculated := v_calc_left;

    IF NEW.fuel_left_manual THEN
        IF NEW.fuel_left IS NULL THEN RAISE EXCEPTION 'Укажите остаток в баке'; END IF;
        NEW.fuel_left := ROUND(NEW.fuel_left, 2);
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
-- 4. Нормы насоса и работы без насоса для машин СВПЧ-1
--    Источник — формулы карточек ЭК (книга «СВПЧ - 1 топливо.xlsx»):
--      МВД411/412/424/407/450 — с насосом 0,20 л/мин;
--      МВД414 — 0,25; МВД417 — 0,33; МВД418/419 — 0,25;
--      без насоса: МВД412 — 0,11; МВД414 — 0,15.
--    Ставки смены караула уже заведены сидом (0,11 / 0,10 / 0,15).
-- ------------------------------------------------------------
INSERT INTO fuel_norms (order_id, vehicle_id, work_type, norm, unit)
SELECT o.id, v.id, w.t, w.n, 'л/мин'
FROM (VALUES
         ('МВД411', 'pump', 0.20), ('МВД412', 'pump', 0.20),
         ('МВД424', 'pump', 0.20), ('МВД407', 'pump', 0.20),
         ('МВД450', 'pump', 0.20), ('МВД414', 'pump', 0.25),
         ('МВД417', 'pump', 0.33), ('МВД418', 'pump', 0.25),
         ('МВД419', 'pump', 0.25),
         ('МВД412', 'no_pump', 0.11), ('МВД414', 'no_pump', 0.15)
     ) AS w(plate, t, n)
JOIN vehicles v ON REPLACE(v.plate, ' ', '') = w.plate
JOIN units u ON u.id = v.unit_id AND u.name LIKE 'СВПЧ-1 %'
JOIN fuel_orders o ON o.valid_from <= DATE '2026-12-31'
                  AND (o.valid_to IS NULL OR o.valid_to >= DATE '2026-01-01')
ON CONFLICT (order_id, vehicle_id, work_type)
DO UPDATE SET norm = EXCLUDED.norm, unit = EXCLUDED.unit;

-- ------------------------------------------------------------
-- 5. Пересчёт всех выездов по новой методике
--    Обновление самого первого выезда машины запускает цепной пересчёт
--    всей цепочки (триггер trips_recalculate_after_change).
--    Ошибка по одной машине (например, отрицательный остаток в старых
--    данных) не отменяет пересчёт остальных — машина попадёт в NOTICE.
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
END;
$$;

COMMIT;

-- ============================================================
-- ИТОГОВАЯ САМОПРОВЕРКА
-- Если запрос вернул строки — по этим машинам остаток не сошёлся
-- с методикой (например, старые данные дали отрицательный остаток,
-- и машина пропущена при пересчёте). Пустой результат — всё в порядке.
-- ============================================================
SELECT v.plate,
       COUNT(*) AS rows_with_old_method
FROM trips t
JOIN vehicles v ON v.id = t.vehicle_id
WHERE t.fuel_left_manual = FALSE
  AND t.fuel_left IS DISTINCT FROM
      ROUND(t.fuel_start + COALESCE(t.fuel_filled, 0) - COALESCE(t.fuel_used, 0), 2)
GROUP BY v.plate
ORDER BY v.plate;

-- ============================================================
-- ПРОВЕРКА ПОСЛЕ ПРИМЕНЕНИЯ
-- Выполняйте по одному запросу: SQL Editor показывает результат
-- только последнего SELECT. Подробный отчёт — в
-- supabase/diagnostics/ek_method_check.sql
-- ============================================================

-- 1. Контрольный расчёт по нормам МВД411 (должно быть 0,55 / 3,6708 / 4,8944)
-- SELECT * FROM calculate_fuel_used(
--     (SELECT id FROM vehicles WHERE REPLACE(plate, ' ', '') = 'МВД411'),
--     DATE '2026-12-01', 0, 0, 0, 0, 5, NULL);
-- SELECT * FROM calculate_fuel_used(
--     (SELECT id FROM vehicles WHERE REPLACE(plate, ' ', '') = 'МВД411'),
--     DATE '2026-12-07', 12, 0, 0, 0, 0, NULL);

-- 2. Точность колонок (fuel_used = 6, fuel_left = 2)
-- SELECT column_name, numeric_precision, numeric_scale
-- FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'trips'
--   AND column_name IN ('fuel_used', 'fuel_left', 'fuel_start', 'fuel_left_calculated')
-- ORDER BY column_name;

-- 3. Контроль остатка по любому месяцу: остаток = начало + заправлено - расход (до сотых)
-- SELECT v.plate, t.trip_date, t.fuel_start, t.fuel_filled, t.fuel_used, t.fuel_left,
--        ROUND(t.fuel_start + t.fuel_filled - t.fuel_used, 2) AS control_left
-- FROM trips t JOIN vehicles v ON v.id = t.vehicle_id
-- WHERE t.fuel_used_manual = FALSE
--   AND t.fuel_left <> ROUND(t.fuel_start + t.fuel_filled - t.fuel_used, 2)
-- ORDER BY v.plate, t.trip_date;
