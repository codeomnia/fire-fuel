-- ============================================================
-- Диагностика функции карточек vehicle_cards_month
--
-- ВАЖНО. Прямой вызов функции из SQL Editor возвращает [] — и это НЕ ошибка:
-- в редакторе нет авторизованного пользователя, поэтому can_access_unit()
-- отсекает все машины, а ветки LATERAL с выездами не выполняются вовсе.
-- Проверка ниже подставляет вход администратора (request.jwt.claims) и
-- вызывает НАСТОЯЩУЮ функцию — так видно и настоящий результат, и текст
-- ошибки, если он есть.
--
-- Скрипт ничего не меняет в данных. Сбросить подмену:
--   RESET request.jwt.claims;
--   RESET request.jwt.claim.sub;
-- ============================================================

CREATE OR REPLACE FUNCTION public.diag_vehicle_cards_month()
RETURNS TABLE(step TEXT, result TEXT)
LANGUAGE plpgsql AS $$
DECLARE
    v_ids UUID[];
    v_uid UUID;
    v_role TEXT;
    v_res JSONB;
    v_err TEXT;
    v_found TEXT;
    v_missing TEXT;
BEGIN
    SELECT array_agg(id) INTO v_ids FROM public.vehicles;

    -- 1. Есть ли функция в базе
    SELECT 'экземпляров: ' || count(*)::text
      INTO v_found
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'vehicle_cards_month';
    RETURN QUERY SELECT '1. Функция в базе', v_found;

    -- 2. Кто может вызывать
    SELECT COALESCE(string_agg(DISTINCT g.rolname, ', '), 'нет явных GRANT')
      INTO v_found
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      CROSS JOIN LATERAL unnest(COALESCE(p.proacl, '{}'::aclitem[])) acl
      JOIN pg_roles g ON g.oid = acl.grantee
     WHERE n.nspname = 'public' AND p.proname = 'vehicle_cards_month'
       AND acl.privilege_type = 'EXECUTE';
    RETURN QUERY SELECT '2. Кто может вызывать', v_found;

    -- 3. Каких столбцов не хватает
    SELECT string_agg(x.t || '.' || x.c, ', ')
      INTO v_missing
      FROM (VALUES
              ('trips','city_km'), ('trips','highway_km'), ('trips','distance'),
              ('trips','pump_min'), ('trips','no_pump_min'), ('trips','shift_duty_min'),
              ('trips','odometer'), ('trips','odometer_start'), ('trips','fuel_filled'),
              ('trips','fuel_start'), ('trips','fuel_used'), ('trips','fuel_left'),
              ('trips','fuel_left_manual'), ('trips','fuel_left_calculated'),
              ('trips','fuel_used_manual'), ('trips','season_override'),
              ('trips','applied_order_id'), ('trips','applied_season'),
              ('vehicle_monthly_balances','opening_fuel'),
              ('vehicle_monthly_balances','opening_odometer'),
              ('vehicle_monthly_balances','opening_fuel_manual'),
              ('vehicle_monthly_balances','opening_odometer_manual'),
              ('vehicle_monthly_balances','month_fuel_filled'),
              ('vehicle_monthly_balances','month_fuel_filled_manual'),
              ('vehicles','initial_fuel'), ('vehicles','odometer_start')
           ) AS x(t, c)
     WHERE NOT EXISTS (
        SELECT 1 FROM information_schema.columns ic
         WHERE ic.table_schema = 'public' AND ic.table_name = x.t AND ic.column_name = x.c
     );
    RETURN QUERY SELECT '3. Отсутствующие столбцы', COALESCE(v_missing, 'все на месте');

    -- 4. Вызов без входа (ожидаемо пусто — так работает фильтр доступа)
    BEGIN
        SELECT public.vehicle_cards_month(v_ids, date_trunc('month', CURRENT_DATE)::date)
          INTO v_res;
        RETURN QUERY SELECT '4. Вызов без входа',
            'карточек: ' || jsonb_array_length(COALESCE(v_res, '[]'::jsonb))
            || ' (пусто — норма: в SQL Editor нет авторизованного пользователя)';
    EXCEPTION WHEN OTHERS THEN
        RETURN QUERY SELECT '4. Вызов без входа', 'ОШИБКА: ' || SQLERRM;
    END;

    -- 5. Тот же вызов, но с подменой входа администратора
    SELECT p.id, p.role INTO v_uid, v_role
      FROM public.users_profiles p
     WHERE p.is_active AND p.role IN ('admin', 'upo_chief')
     ORDER BY (p.role = 'admin') DESC
     LIMIT 1;

    IF v_uid IS NULL THEN
        RETURN QUERY SELECT '5. Вызов под входом', 'в users_profiles нет активного admin/upo_chief';
        RETURN;
    END IF;

    PERFORM set_config('request.jwt.claim.sub', v_uid::text, false);
    PERFORM set_config('request.jwt.claims',
        json_build_object('sub', v_uid::text, 'role', 'authenticated')::text, false);

    BEGIN
        SELECT public.vehicle_cards_month(v_ids, date_trunc('month', CURRENT_DATE)::date)
          INTO v_res;
        RETURN QUERY SELECT '5. Вызов под входом',
            'ОК, карточек: ' || jsonb_array_length(COALESCE(v_res, '[]'::jsonb))
            || ' (роль: ' || v_role || ')';
    EXCEPTION WHEN OTHERS THEN
        v_err := SQLERRM;
        RETURN QUERY SELECT '5. Вызов под входом', 'ОШИБКА: ' || v_err;
    END;

    PERFORM set_config('request.jwt.claim.sub', '', false);
    PERFORM set_config('request.jwt.claims', '', false);
END;
$$;

SELECT * FROM public.diag_vehicle_cards_month();
