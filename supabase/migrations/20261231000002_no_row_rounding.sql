-- ============================================================
-- Остаток топлива без построчного округления.
--
-- Расход выезда считается точно по нормам приказа:
--   city_km * city_norm + highway_km * highway_norm +
--   pump_min * pump_norm + no_pump_min * no_pump_norm +
--   shift_duty_min * shift_norm.
--
-- Остаток в баке ведётся точным:
--   K = K_prev + заправлено − израсходовано
-- без ROUND на каждой строке. Округление до сотых выполняется только
-- при показе в интерфейсе и в отчётных форматах.
-- Ручные остатки (fuel_left_manual) и ручные начала (fuel_start_manual)
-- сохраняются как введены.
--
-- Заменяет формулу из 20261231000001_paper_card_exact_fuel_used.sql.
-- Применять после неё. Миграция идемпотентна.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Триггер выезда: точный остаток без построчного округления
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

    -- Расход выезда считается точно по нормам приказа, без округления.
    -- Остаток тоже не округляется построчно: точное значение передаётся
    -- следующему выезду и округляется только при показе/выводе отчёта.
    v_calc_left := COALESCE(v_prev, 0) + COALESCE(NEW.fuel_filled, 0) - COALESCE(NEW.fuel_used, 0);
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
-- 2. Карточка месяца: возвращать точный остаток последнего выезда
--    (раньше здесь было ROUND(v_closing_fuel, 2)).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vehicle_cards_month(p_vehicle_ids uuid[], p_month date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_result jsonb := '[]'::jsonb;
  v_vehicle_id uuid;
  v_opening_fuel numeric := 0;
  v_opening_odo numeric := 0;
  v_filled_auto numeric := 0;
  v_filled_total numeric := 0;
  v_used_total numeric := 0;
  v_km_total numeric := 0;
  v_minutes_total numeric := 0;
  v_trips_count int := 0;
  v_last_date text;
  v_closing_fuel numeric := 0;
  v_closing_odo numeric := 0;
  v_balance_id uuid;
  v_has_opening boolean := false;
  v_opening_fuel_manual boolean := false;
  v_opening_odo_manual boolean := false;
  v_filled_manual boolean := false;
  v_month_fuel_filled numeric := 0;
  v_month_start date;
  v_month_end date;
  v_trips_json jsonb;
BEGIN
  v_month_start := date_trunc('month', p_month)::date;
  v_month_end := v_month_start + interval '1 month';

  FOREACH v_vehicle_id IN ARRAY p_vehicle_ids
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM vehicles v 
      WHERE v.id = v_vehicle_id 
      AND public.can_access_unit(v.unit_id)
    ) THEN
      CONTINUE;
    END IF;

    v_balance_id := NULL;
    v_opening_fuel := 0;
    v_opening_odo := 0;
    v_opening_fuel_manual := false;
    v_opening_odo_manual := false;
    v_month_fuel_filled := 0;
    v_filled_manual := false;
    v_filled_auto := 0;
    v_used_total := 0;
    v_km_total := 0;
    v_minutes_total := 0;
    v_trips_count := 0;
    v_last_date := NULL;
    v_closing_fuel := 0;
    v_closing_odo := 0;
    v_trips_json := '[]'::jsonb;

    SELECT id, opening_fuel, opening_odometer,
           opening_fuel_manual, opening_odometer_manual,
           month_fuel_filled, month_fuel_filled_manual
    INTO v_balance_id, v_opening_fuel, v_opening_odo,
         v_opening_fuel_manual, v_opening_odo_manual,
         v_month_fuel_filled, v_filled_manual
    FROM vehicle_monthly_balances
    WHERE vehicle_id = v_vehicle_id
      AND month_start = v_month_start;

    v_has_opening := v_balance_id IS NOT NULL;
    v_opening_fuel := COALESCE(v_opening_fuel, 0);
    v_opening_odo := COALESCE(v_opening_odo, 0);
    v_month_fuel_filled := COALESCE(v_month_fuel_filled, 0);

    SELECT
      COALESCE(SUM(fuel_filled), 0),
      COALESCE(SUM(fuel_used), 0),
      COALESCE(SUM(COALESCE(city_km,0) + COALESCE(highway_km,0)), 0),
      COALESCE(SUM(COALESCE(pump_min,0) + COALESCE(no_pump_min,0) + COALESCE(shift_duty_min,0)), 0),
      COUNT(*)
    INTO v_filled_auto, v_used_total, v_km_total, v_minutes_total, v_trips_count
    FROM trips
    WHERE vehicle_id = v_vehicle_id
      AND trip_date >= v_month_start
      AND trip_date < v_month_end;

    v_filled_total := COALESCE(v_month_fuel_filled, v_filled_auto);

    SELECT trip_date::text INTO v_last_date
    FROM trips
    WHERE vehicle_id = v_vehicle_id
      AND trip_date >= v_month_start
      AND trip_date < v_month_end
    ORDER BY trip_date DESC, created_at DESC
    LIMIT 1;

    SELECT fuel_left INTO v_closing_fuel
    FROM trips
    WHERE vehicle_id = v_vehicle_id
      AND trip_date >= v_month_start
      AND trip_date < v_month_end
    ORDER BY trip_date DESC, created_at DESC
    LIMIT 1;
    
    IF v_closing_fuel IS NULL THEN
      v_closing_fuel := v_opening_fuel + v_filled_total - v_used_total;
    END IF;

    -- СПИДОМЕТР В КОНЦЕ = НАЧАЛО + СУММА КМ
    v_closing_odo := v_opening_odo + v_km_total;

    -- Остаток не округляется: возвращается точное значение последнего выезда.

    SELECT COALESCE(
      (SELECT json_agg(row_to_json(t))::jsonb
       FROM (
         SELECT 
           t.id,
           t.trip_date,
           t.work_description,
           COALESCE(t.city_km, 0) as city_km,
           COALESCE(t.highway_km, 0) as highway_km,
           COALESCE(t.city_km, 0) + COALESCE(t.highway_km, 0) as distance,
           COALESCE(t.pump_min, 0) as pump_min,
           COALESCE(t.no_pump_min, 0) as no_pump_min,
           COALESCE(t.shift_duty_min, 0) as shift_duty_min,
           t.odometer,
           t.odometer_start,
           COALESCE(t.fuel_filled, 0) as fuel_filled,
           t.fuel_start,
           t.fuel_used,
           t.fuel_left,
           COALESCE(t.fuel_left_manual, false) as fuel_left_manual,
           t.fuel_left_calculated,
           COALESCE(t.fuel_used_manual, false) as fuel_used_manual,
           t.season_override,
           t.applied_order_id,
           t.applied_season,
           t.created_by,
           t.created_at
         FROM trips t
         WHERE t.vehicle_id = v_vehicle_id
           AND t.trip_date >= v_month_start
           AND t.trip_date < v_month_end
         ORDER BY t.trip_date ASC, t.created_at ASC
       ) t
      ),
      '[]'::jsonb
    )
    INTO v_trips_json;

    v_result := v_result || jsonb_build_object(
      'vehicle_id', v_vehicle_id,
      'plate', (SELECT plate FROM vehicles WHERE id = v_vehicle_id),
      'brand', (SELECT brand FROM vehicles WHERE id = v_vehicle_id),
      'vehicle_type', (SELECT vehicle_type FROM vehicles WHERE id = v_vehicle_id),
      'fuel_type', (SELECT fuel_type FROM vehicles WHERE id = v_vehicle_id),
      'tank_capacity', (SELECT tank_capacity FROM vehicles WHERE id = v_vehicle_id),
      'unit_name', (SELECT u.name FROM vehicles v JOIN units u ON u.id = v.unit_id WHERE v.id = v_vehicle_id),
      'opening_fuel', v_opening_fuel,
      'opening_odometer', v_opening_odo,
      'balance_id', v_balance_id,
      'has_opening', v_has_opening,
      'opening_fuel_manual', v_opening_fuel_manual,
      'opening_odometer_manual', v_opening_odo_manual,
      'filled_auto', v_filled_auto,
      'filled_total', v_filled_total,
      'filled_manual', v_filled_manual,
      'used_total', v_used_total,
      'km_total', v_km_total,
      'minutes_total', v_minutes_total,
      'closing_fuel', v_closing_fuel,
      'closing_odometer', v_closing_odo,
      'last_trip_date', v_last_date,
      'trips_count', v_trips_count,
      'trips', v_trips_json
    );
  END LOOP;

  RETURN v_result;
END;
$function$;

-- ------------------------------------------------------------
-- 2b. Служебные функции пересчёта: без округления остатка
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fix_fuel_calc(p_vehicle_plate text, p_from_date date)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_vehicle_id UUID;
  v_trip RECORD;
  v_prev_fuel NUMERIC;
  v_fuel_used NUMERIC;
  v_fuel_left NUMERIC;
BEGIN
  SELECT id INTO v_vehicle_id FROM vehicles WHERE plate = p_vehicle_plate;
  IF v_vehicle_id IS NULL THEN
    RAISE EXCEPTION 'Vehicle not found: %', p_vehicle_plate;
  END IF;
  SELECT COALESCE(
    (SELECT t.fuel_left FROM trips t 
     WHERE t.vehicle_id = v_vehicle_id AND t.trip_date < p_from_date
     ORDER BY t.trip_date DESC, t.created_at DESC LIMIT 1),
    (SELECT v.initial_fuel FROM vehicles v WHERE v.id = v_vehicle_id),
    0
  ) INTO v_prev_fuel;
  FOR v_trip IN
    SELECT id, trip_date, city_km, highway_km, pump_min, no_pump_min, 
           shift_duty_min, fuel_filled, season_override
    FROM trips
    WHERE vehicle_id = v_vehicle_id AND trip_date >= p_from_date
    ORDER BY trip_date ASC, created_at ASC
  LOOP
    SELECT fuel_used INTO v_fuel_used
    FROM calculate_fuel_used(
      v_vehicle_id, v_trip.trip_date, v_trip.city_km, v_trip.highway_km,
      v_trip.pump_min, v_trip.no_pump_min, v_trip.shift_duty_min,
      v_trip.season_override
    );
    v_fuel_left := v_prev_fuel + COALESCE(v_trip.fuel_filled, 0) - COALESCE(v_fuel_used, 0);
    UPDATE trips
    SET fuel_used = v_fuel_used,
        fuel_left = v_fuel_left,
        updated_at = NOW()
    WHERE id = v_trip.id;
    v_prev_fuel := v_fuel_left;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fix_fuel_calculation(p_vehicle_plate text, p_from_date date)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_vehicle_id UUID;
  v_trip RECORD;
  v_prev_fuel NUMERIC;
  v_fuel_used NUMERIC;
  v_fuel_left NUMERIC;
BEGIN
  SELECT id INTO v_vehicle_id FROM vehicles WHERE plate = p_vehicle_plate;
  IF v_vehicle_id IS NULL THEN
    RAISE EXCEPTION 'Машина % не найдена', p_vehicle_plate;
  END IF;

  SELECT COALESCE(
    (SELECT t.fuel_left FROM trips t 
     WHERE t.vehicle_id = v_vehicle_id AND t.trip_date < p_from_date
     ORDER BY t.trip_date DESC, t.created_at DESC LIMIT 1),
    (SELECT v.initial_fuel FROM vehicles v WHERE v.id = v_vehicle_id),
    0
  ) INTO v_prev_fuel;

  FOR v_trip IN
    SELECT id, trip_date, city_km, highway_km, pump_min, no_pump_min, 
           shift_duty_min, fuel_filled, season_override
    FROM trips
    WHERE vehicle_id = v_vehicle_id AND trip_date >= p_from_date
    ORDER BY trip_date ASC, created_at ASC
  LOOP
    SELECT fuel_used INTO v_fuel_used
    FROM calculate_fuel_used(
      v_vehicle_id, v_trip.trip_date, v_trip.city_km, v_trip.highway_km,
      v_trip.pump_min, v_trip.no_pump_min, v_trip.shift_duty_min,
      v_trip.season_override
    );

    v_fuel_left := v_prev_fuel + COALESCE(v_trip.fuel_filled, 0) - COALESCE(v_fuel_used, 0);

    UPDATE trips
    SET fuel_used = v_fuel_used,
        fuel_left = v_fuel_left,
        updated_at = NOW()
    WHERE id = v_trip.id;

    v_prev_fuel := v_fuel_left;
  END LOOP;
END;
$function$;

-- ------------------------------------------------------------
-- 3. Пересчёт всей цепочки выездов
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
-- 4. Самопроверка: автоматические остатки совпадают с точной формулой
--    fuel_left = fuel_start + заправлено − израсходовано
-- ------------------------------------------------------------
DO $$
DECLARE
    v_bad INT;
BEGIN
    SELECT COUNT(*) INTO v_bad
    FROM trips t
    WHERE t.fuel_left_manual = FALSE
      AND t.fuel_left IS DISTINCT FROM
          t.fuel_start + COALESCE(t.fuel_filled, 0) - COALESCE(t.fuel_used, 0);
    IF v_bad > 0 THEN
        RAISE EXCEPTION 'Остаток не совпадает с точной формулой в % строках', v_bad;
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
--       t.fuel_start + COALESCE(t.fuel_filled, 0) - COALESCE(t.fuel_used, 0)
-- ORDER BY v.plate, t.trip_date, t.created_at;
-- ============================================================
