-- ============================================================
-- Пересчёт уже сохранённых выездов по новой логике смены караула
-- ============================================================
-- Пересчитываются все выезды машин, у которых есть минуты смены, по порядку (дата, время ввода):
-- расход берётся по актуальным нормам, остатки последующих выездов выстраиваются цепочкой.
-- Не затрагиваются: выезды с ручной корректировкой расхода (fuel_used_manual) и введённые вручную остатки (fuel_left_manual)
-- остаются точками отсчёта. Выезд, который не удаётся пересчитать (например, получился бы отрицательный остаток), пропускается
-- с сообщением NOTICE, остальные пересчитываются. Миграцию можно запускать повторно.
DO $$
DECLARE r RECORD; v_done INT := 0; v_skipped INT := 0;
BEGIN
    FOR r IN
        SELECT t.id
        FROM trips t
        WHERE t.vehicle_id IN (SELECT DISTINCT vehicle_id FROM trips WHERE shift_duty_min > 0)
        ORDER BY t.vehicle_id, t.trip_date, t.created_at
    LOOP
        BEGIN
            UPDATE trips SET updated_at = NOW() WHERE id = r.id;  -- триггер пересчитает расход и остаток
            v_done := v_done + 1;
        EXCEPTION WHEN others THEN
            v_skipped := v_skipped + 1;
            RAISE NOTICE 'Выезд % не пересчитан: %', r.id, SQLERRM;
        END;
    END LOOP;
    RAISE NOTICE 'Пересчитано выездов: %, пропущено: %', v_done, v_skipped;
END;
$$;
