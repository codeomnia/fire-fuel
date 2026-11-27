-- ============================================================
-- Миграция 008: изоляция по подразделениям, удаление (админ), регистрация
-- ============================================================

-- 1) Права на удаление (кто именно может удалять, решают RLS-политики ниже)
GRANT DELETE ON vehicles, trips TO authenticated;

-- 2) Удаление выездов: только администратор; остатки последующих выездов пересчитываются
CREATE OR REPLACE FUNCTION trg_trips_no_delete() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NOT is_admin() THEN
        RAISE EXCEPTION 'Удалять выезды может только администратор';
    END IF;
    RETURN OLD;
END;
$$;

DROP POLICY IF EXISTS "trips_delete" ON trips;
CREATE POLICY "trips_delete" ON trips FOR DELETE TO authenticated USING (is_admin());

CREATE OR REPLACE FUNCTION trg_trips_recalc_after_delete() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT id FROM trips
             WHERE vehicle_id = OLD.vehicle_id AND (trip_date, created_at) > (OLD.trip_date, OLD.created_at)
             ORDER BY trip_date, created_at
    LOOP
        UPDATE trips SET updated_at = NOW() WHERE id = r.id;  -- триггер пересчитает остаток
    END LOOP;
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trips_recalc_after_delete ON trips;
CREATE TRIGGER trips_recalc_after_delete AFTER DELETE ON trips
    FOR EACH ROW EXECUTE FUNCTION trg_trips_recalc_after_delete();

-- 3) Профили: пользователь не может сменить себе подразделение, роль и активность
DROP POLICY IF EXISTS "users_profiles_insert" ON users_profiles;
CREATE POLICY "users_profiles_insert" ON users_profiles FOR INSERT TO authenticated WITH CHECK (is_admin());

DROP POLICY IF EXISTS "users_profiles_update" ON users_profiles;
CREATE POLICY "users_profiles_update" ON users_profiles FOR UPDATE TO authenticated
    USING (is_admin() OR id = auth.uid())
    WITH CHECK (
        is_admin() OR (
            id = auth.uid()
            AND role = auth_user_role()
            AND unit_id IS NOT DISTINCT FROM auth_user_unit_id()
            AND is_active = (SELECT p.is_active FROM users_profiles p WHERE p.id = auth.uid())
        )
    );

-- 4) Регистрация: подразделение выбирается при регистрации, роль всегда «водитель»
CREATE OR REPLACE FUNCTION handle_new_user() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_unit UUID;
BEGIN
    BEGIN
        v_unit := NULLIF(NEW.raw_user_meta_data->>'unit_id', '')::uuid;
    EXCEPTION WHEN others THEN
        v_unit := NULL;
    END;
    IF v_unit IS NOT NULL AND NOT EXISTS (SELECT 1 FROM units WHERE id = v_unit AND is_active) THEN
        v_unit := NULL;
    END IF;
    INSERT INTO users_profiles (id, role, full_name, unit_id)
    VALUES (NEW.id, 'driver',
            COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), NEW.email), v_unit)
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

-- Список подразделений для формы регистрации (доступен без входа, только id и название)
CREATE OR REPLACE FUNCTION get_public_units() RETURNS TABLE (id UUID, name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT u.id, u.name FROM units u WHERE u.is_active ORDER BY u.name;
$$;
GRANT EXECUTE ON FUNCTION get_public_units() TO anon, authenticated;

-- 5) Исправление аудита: «column reference key is ambiguous» ломало любое обновление выезда
CREATE OR REPLACE FUNCTION trg_audit_trips()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_user_id UUID; v_old JSONB; v_new JSONB; v_changed TEXT[];
BEGIN
    v_user_id := auth.uid();
    IF TG_OP = 'INSERT' THEN
        INSERT INTO audit_log (table_name, record_id, action, new_data, user_id)
        VALUES ('trips', NEW.id, 'INSERT', to_jsonb(NEW), v_user_id);
        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
        v_old := to_jsonb(OLD); v_new := to_jsonb(NEW);
        SELECT array_agg(n.key) INTO v_changed FROM jsonb_each(v_new) n
        JOIN jsonb_each(v_old) o ON n.key = o.key
        WHERE n.value IS DISTINCT FROM o.value AND n.key NOT IN ('updated_at', 'updated_by');
        INSERT INTO audit_log (table_name, record_id, action, old_data, new_data, changed_fields, user_id)
        VALUES ('trips', NEW.id, 'UPDATE', v_old, v_new, v_changed, v_user_id);
        RETURN NEW;
    END IF;
    RETURN NULL;
END;
$$;
