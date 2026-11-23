-- ============================================================
-- Миграция 003: Права на функции и дополнительные RPC
-- ============================================================

-- Разрешаем authenticated вызывать расчётные функции
GRANT EXECUTE ON FUNCTION calculate_fuel_used(UUID, DATE, NUMERIC, NUMERIC, NUMERIC, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION get_previous_fuel_left(UUID, DATE, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION get_active_fuel_order(DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION get_season_for_date(DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION auth_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION auth_user_unit_id() TO authenticated;
GRANT EXECUTE ON FUNCTION is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION is_chief_or_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION can_access_unit(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION is_period_closed(UUID, DATE) TO authenticated;

-- Убедимся, что view доступен
GRANT SELECT ON v_trips_detailed TO authenticated;
GRANT SELECT ON v_trips_detailed TO anon; -- на случай публичного доступа (не нужен, но безопасно)
