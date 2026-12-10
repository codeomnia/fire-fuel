-- ============================================================
-- Диагностика функции карточек vehicle_cards_month
--
-- Выполнить в Supabase → SQL Editor и прислать результат (или хотя бы
-- строку «5. Вызов функции»). Скрипт ничего не меняет в данных.
--
-- Быстрый вариант (одна строка) — показывает текст ошибки вызова:
--
--   SELECT * FROM public.vehicle_cards_month(
--       (SELECT array_agg(id) FROM public.vehicles),
--       date_trunc('month', CURRENT_DATE)::date
--   );
--
-- Полный вариант — отчёт ниже.
-- ============================================================

CREATE OR REPLACE FUNCTION public.diag_vehicle_cards_month()
RETURNS TABLE(step TEXT, result TEXT)
LANGUAGE plpgsql AS $$
DECLARE
    v_ids UUID[];
    v_res JSONB;
    v_found TEXT;
    v_missing TEXT;
BEGIN
    SELECT array_agg(id) INTO v_ids FROM public.vehicles;

    SELECT 'экземпляров: ' || count(*)::text
      INTO v_found
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'vehicle_cards_month';
    RETURN QUERY SELECT '1. Функция в базе', v_found;

    SELECT COALESCE(string_agg(g.rolname, ', '), 'нет явных GRANT')
      INTO v_found
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      CROSS JOIN LATERAL unnest(COALESCE(p.proacl, '{}'::aclitem[])) acl
      JOIN pg_roles g ON g.oid = acl.grantee
     WHERE n.nspname = 'public' AND p.proname = 'vehicle_cards_month'
       AND acl.privilege_type = 'EXECUTE';
    RETURN QUERY SELECT '2. Кто может вызывать', v_found;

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

    BEGIN
        SELECT public.vehicle_cards_month(v_ids, date_trunc('month', CURRENT_DATE)::date)
          INTO v_res;
        RETURN QUERY SELECT '4. Вызов функции',
            'ОК, карточек: ' || jsonb_array_length(COALESCE(v_res, '[]'::jsonb));
    EXCEPTION WHEN OTHERS THEN
        RETURN QUERY SELECT '4. Вызов функции', 'ОШИБКА: ' || SQLERRM;
    END;
END;
$$;

SELECT * FROM public.diag_vehicle_cards_month();
