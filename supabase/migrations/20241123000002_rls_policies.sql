-- ============================================================
-- Миграция 002: Row Level Security (RLS) политики
-- ============================================================

ALTER TABLE units ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE fuel_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE fuel_norms ENABLE ROW LEVEL SECURITY;
ALTER TABLE users_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE closed_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION auth_user_role()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT role FROM users_profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION auth_user_unit_id()
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT unit_id FROM users_profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION is_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
        SELECT 1 FROM users_profiles
        WHERE id = auth.uid() AND role = 'admin' AND is_active = TRUE
    );
$$;

CREATE OR REPLACE FUNCTION is_chief_or_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
        SELECT 1 FROM users_profiles
        WHERE id = auth.uid() AND role IN ('admin', 'chief') AND is_active = TRUE
    );
$$;

CREATE OR REPLACE FUNCTION can_access_unit(p_unit_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT is_admin() OR auth_user_unit_id() = p_unit_id;
$$;

CREATE OR REPLACE FUNCTION is_period_closed(p_unit_id UUID, p_date DATE)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
        SELECT 1 FROM closed_periods
        WHERE unit_id = p_unit_id
          AND year = EXTRACT(YEAR FROM p_date)::INTEGER
          AND month = EXTRACT(MONTH FROM p_date)::INTEGER
    );
$$;

CREATE POLICY "units_select" ON units FOR SELECT TO authenticated
    USING (is_admin() OR id = auth_user_unit_id() OR is_active = TRUE);
CREATE POLICY "units_insert" ON units FOR INSERT TO authenticated WITH CHECK (is_admin());
CREATE POLICY "units_update" ON units FOR UPDATE TO authenticated USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY "units_delete" ON units FOR DELETE TO authenticated USING (is_admin());

CREATE POLICY "vehicles_select" ON vehicles FOR SELECT TO authenticated
    USING (is_admin() OR can_access_unit(unit_id));
CREATE POLICY "vehicles_insert" ON vehicles FOR INSERT TO authenticated
    WITH CHECK (is_admin() OR (is_chief_or_admin() AND can_access_unit(unit_id)));
CREATE POLICY "vehicles_update" ON vehicles FOR UPDATE TO authenticated
    USING (is_admin() OR (is_chief_or_admin() AND can_access_unit(unit_id)))
    WITH CHECK (is_admin() OR (is_chief_or_admin() AND can_access_unit(unit_id)));
CREATE POLICY "vehicles_delete" ON vehicles FOR DELETE TO authenticated USING (is_admin());

CREATE POLICY "fuel_orders_select" ON fuel_orders FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "fuel_orders_insert" ON fuel_orders FOR INSERT TO authenticated WITH CHECK (is_admin() OR is_chief_or_admin());
CREATE POLICY "fuel_orders_update" ON fuel_orders FOR UPDATE TO authenticated USING (is_admin() OR is_chief_or_admin()) WITH CHECK (is_admin() OR is_chief_or_admin());
CREATE POLICY "fuel_orders_delete" ON fuel_orders FOR DELETE TO authenticated USING (is_admin());

CREATE POLICY "fuel_norms_select" ON fuel_norms FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY "fuel_norms_insert" ON fuel_norms FOR INSERT TO authenticated WITH CHECK (is_admin() OR is_chief_or_admin());
CREATE POLICY "fuel_norms_update" ON fuel_norms FOR UPDATE TO authenticated USING (is_admin() OR is_chief_or_admin()) WITH CHECK (is_admin() OR is_chief_or_admin());
CREATE POLICY "fuel_norms_delete" ON fuel_norms FOR DELETE TO authenticated USING (is_admin() OR is_chief_or_admin());

CREATE POLICY "users_profiles_select" ON users_profiles FOR SELECT TO authenticated
    USING (is_admin() OR id = auth.uid() OR (unit_id IS NOT NULL AND can_access_unit(unit_id)));
CREATE POLICY "users_profiles_insert" ON users_profiles FOR INSERT TO authenticated
    WITH CHECK (is_admin() OR id = auth.uid());
CREATE POLICY "users_profiles_update" ON users_profiles FOR UPDATE TO authenticated
    USING (is_admin() OR id = auth.uid())
    WITH CHECK (is_admin() OR (id = auth.uid() AND role = (SELECT role FROM users_profiles WHERE id = auth.uid())));
CREATE POLICY "users_profiles_delete" ON users_profiles FOR DELETE TO authenticated USING (is_admin());

CREATE POLICY "trips_select" ON trips FOR SELECT TO authenticated
    USING (is_admin() OR EXISTS (SELECT 1 FROM vehicles v WHERE v.id = trips.vehicle_id AND can_access_unit(v.unit_id)));
CREATE POLICY "trips_insert" ON trips FOR INSERT TO authenticated
    WITH CHECK ((is_admin() OR EXISTS (SELECT 1 FROM vehicles v WHERE v.id = vehicle_id AND can_access_unit(v.unit_id)))
        AND NOT is_period_closed((SELECT unit_id FROM vehicles WHERE id = vehicle_id), trip_date));
CREATE POLICY "trips_update" ON trips FOR UPDATE TO authenticated
    USING ((is_admin() OR EXISTS (SELECT 1 FROM vehicles v WHERE v.id = trips.vehicle_id AND can_access_unit(v.unit_id)))
        AND (is_admin() OR NOT is_period_closed((SELECT unit_id FROM vehicles WHERE id = trips.vehicle_id), trips.trip_date)))
    WITH CHECK ((is_admin() OR EXISTS (SELECT 1 FROM vehicles v WHERE v.id = vehicle_id AND can_access_unit(v.unit_id)))
        AND (is_admin() OR NOT is_period_closed((SELECT unit_id FROM vehicles WHERE id = vehicle_id), trip_date)));
CREATE POLICY "trips_delete" ON trips FOR DELETE TO authenticated USING (FALSE);

CREATE POLICY "closed_periods_select" ON closed_periods FOR SELECT TO authenticated
    USING (is_admin() OR can_access_unit(unit_id));
CREATE POLICY "closed_periods_insert" ON closed_periods FOR INSERT TO authenticated
    WITH CHECK (is_chief_or_admin() AND (is_admin() OR can_access_unit(unit_id)));
CREATE POLICY "closed_periods_update" ON closed_periods FOR UPDATE TO authenticated USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY "closed_periods_delete" ON closed_periods FOR DELETE TO authenticated USING (is_admin());

CREATE POLICY "audit_log_select" ON audit_log FOR SELECT TO authenticated USING (is_admin() OR is_chief_or_admin());
CREATE POLICY "audit_log_insert" ON audit_log FOR INSERT TO authenticated WITH CHECK (TRUE);
CREATE POLICY "audit_log_no_update" ON audit_log FOR UPDATE TO authenticated USING (FALSE);
CREATE POLICY "audit_log_no_delete" ON audit_log FOR DELETE TO authenticated USING (FALSE);

GRANT SELECT ON v_trips_detailed TO authenticated;
