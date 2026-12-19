-- ============================================================
-- Удаление устаревших RPC статистики топлива и ограничение доступа
--
-- 1) Старые overload-функции с p_unit/p_unit_ids от прежних версий
--    страницы «Сводка» больше не используются фронтендом.
--    fuel_stats_summary(uuid[]) при этом была SECURITY DEFINER без
--    проверки области видимости и позволяла читать агрегаты по
--    произвольным подразделениям (включая anon).
-- 2) get_current_fuel_left(uuid[]) — устаревшая SECURITY DEFINER
--    функция без проверки прав, также доступная анонимно.
-- 3) Закрываем PUBLIC/anon доступ к действующим RPC статистики;
--    authenticated сохраняет доступ. stats_scope_ids остаётся
--    внутренним helper'ом (вызывается из SECURITY DEFINER функций
--    от имени владельца), напрямую ролям не выдаётся.
-- ============================================================

DROP FUNCTION IF EXISTS public.fuel_stats_summary(uuid);
DROP FUNCTION IF EXISTS public.fuel_stats_summary(uuid[]);
DROP FUNCTION IF EXISTS public.fuel_stats_series(text, date, date, uuid);
DROP FUNCTION IF EXISTS public.fuel_stats_breakdown(date, date, uuid);
DROP FUNCTION IF EXISTS public.get_current_fuel_left(uuid[]);
DROP FUNCTION IF EXISTS public.stats_scope(uuid);

REVOKE ALL ON FUNCTION public.fuel_stats_series(text, date, date, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fuel_stats_breakdown(date, date, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fuel_stats_by_fuel(date, date, uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fuel_stats_vehicles(uuid[], date) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
    public.fuel_stats_series(text, date, date, uuid[]),
    public.fuel_stats_breakdown(date, date, uuid[]),
    public.fuel_stats_by_fuel(date, date, uuid[]),
    public.fuel_stats_vehicles(uuid[], date)
TO authenticated;

REVOKE ALL ON FUNCTION public.stats_scope_ids(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.vehicle_fuel_left(uuid, date) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
