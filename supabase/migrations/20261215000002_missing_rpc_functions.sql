-- ============================================================
-- Отсутствующие RPC-функции, которые вызывает фронтенд:
--   * bulk_shift_duty(UUID[], DATE)  — кнопка «Смена караула»
--     на странице «Выезд» (TripEntryPage);
--   * recalculate_trips_for_vehicle(UUID, DATE) — пересчёт выездов
--     одной машины (VehiclesPage);
--   * recalculate_all_trips() — «Пересчитать все выезды» (VehiclesPage).
-- Без этой миграции эти кнопки падают с PGRST202 (функция не найдена).
-- Применять после 20261210000001_ek_method_no_rounding.sql.
-- ============================================================

-- ---------- 1. Смена караула для нескольких машин ----------
-- Для каждой машины с shift_minutes > 0 создаёт выезд «Смена караула»
-- на указанную дату: пробег 0, минуты смены = shift_minutes машины,
-- спидометр не меняется. Машины без нормы смены и уже имеющиеся
-- смены на эту дату пропускаются.
DROP FUNCTION IF EXISTS bulk_shift_duty(UUID[], DATE);
CREATE FUNCTION bulk_shift_duty(
    p_vehicle_ids UUID[],
    p_trip_date DATE
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_vid UUID;
    v_odo NUMERIC;
    v_unit_id UUID;
    v_created INT := 0;
    v_skipped INT := 0;
BEGIN
    IF auth_user_role() NOT IN ('admin', 'upo_chief', 'chief', 'deputy') THEN
        RAISE EXCEPTION 'Смены караула создают admin, upo_chief, chief и deputy';
    END IF;

    FOR i IN COALESCE(array_lower(p_vehicle_ids, 1), 0) .. COALESCE(array_upper(p_vehicle_ids, 1), -1)
    LOOP
        v_vid := p_vehicle_ids[i];
        IF v_vid IS NULL THEN CONTINUE; END IF;

        SELECT v.unit_id INTO v_unit_id FROM vehicles v
        WHERE v.id = v_vid AND v.is_active;
        IF v_unit_id IS NULL THEN
            v_skipped := v_skipped + 1; CONTINUE;
        END IF;

        -- Легковые и техника без нормы смены не участвуют.
        IF NOT EXISTS (
            SELECT 1 FROM vehicles
            WHERE id = v_vid AND COALESCE(shift_minutes, 0) > 0
        ) THEN
            v_skipped := v_skipped + 1; CONTINUE;
        END IF;

        -- Период закрыт — не трогаем.
        IF is_period_closed(v_unit_id, p_trip_date) THEN
            v_skipped := v_skipped + 1; CONTINUE;
        END IF;

        -- Смена на эту дату уже есть.
        IF EXISTS (
            SELECT 1 FROM trips
            WHERE vehicle_id = v_vid
              AND trip_date = p_trip_date
              AND work_description = 'Смена караула'
        ) THEN
            v_skipped := v_skipped + 1; CONTINUE;
        END IF;

        v_odo := get_previous_odometer(v_vid, p_trip_date);

        INSERT INTO trips (
            vehicle_id, trip_date, work_description,
            city_km, highway_km, distance,
            pump_min, no_pump_min, shift_duty_min,
            odometer, odometer_start, fuel_filled,
            created_by
        ) VALUES (
            v_vid, p_trip_date, 'Смена караула',
            0, 0, 0,
            0, 0, (SELECT shift_minutes FROM vehicles WHERE id = v_vid),
            COALESCE(v_odo, 0), COALESCE(v_odo, 0), 0,
            v_uid
        );
        v_created := v_created + 1;
    END LOOP;

    RETURN jsonb_build_object('created', v_created, 'skipped', v_skipped);
END $$;
GRANT EXECUTE ON FUNCTION bulk_shift_duty(UUID[], DATE) TO authenticated;

-- ---------- 2. Пересчёт выездов одной машины ----------
-- Обёртка над recalculate_vehicle_trips_from: возвращает число
-- пересчитанных выездов.
DROP FUNCTION IF EXISTS recalculate_trips_for_vehicle(UUID, DATE);
CREATE FUNCTION recalculate_trips_for_vehicle(
    p_vehicle_id UUID,
    p_from_date DATE
)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_count INT;
BEGIN
    IF auth_user_role() NOT IN ('admin', 'upo_chief', 'chief', 'deputy') THEN
        RAISE EXCEPTION 'Пересчёт выполняют admin, upo_chief, chief и deputy';
    END IF;

    SELECT count(*) INTO v_count FROM trips
    WHERE vehicle_id = p_vehicle_id AND trip_date >= p_from_date;

    PERFORM recalculate_vehicle_trips_from(p_vehicle_id, p_from_date);
    RETURN v_count;
END $$;
GRANT EXECUTE ON FUNCTION recalculate_trips_for_vehicle(UUID, DATE) TO authenticated;

-- ---------- 3. Пересчёт выездов всех машин ----------
-- Возвращает jsonb с числом машин и выездов, как ждёт VehiclesPage.
DROP FUNCTION IF EXISTS recalculate_all_trips();
CREATE FUNCTION recalculate_all_trips()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    r RECORD;
    v_trips INT := 0;
    v_vehicles INT := 0;
BEGIN
    IF auth_user_role() NOT IN ('admin', 'upo_chief') THEN
        RAISE EXCEPTION 'Полный пересчёт выполняют только admin и upo_chief';
    END IF;

    FOR r IN SELECT id FROM vehicles WHERE is_active ORDER BY plate
    LOOP
        SELECT count(*) INTO v_trips FROM trips
        WHERE vehicle_id = r.id;
        PERFORM recalculate_vehicle_trips_from(r.id, DATE '2026-01-01');
        v_vehicles := v_vehicles + 1;
    END LOOP;

    RETURN jsonb_build_object('vehicles_count', v_vehicles, 'trips_count', v_trips);
END $$;
GRANT EXECUTE ON FUNCTION recalculate_all_trips() TO authenticated;
