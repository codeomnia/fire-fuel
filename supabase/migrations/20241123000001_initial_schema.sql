-- ============================================================
-- Миграция 001: Начальная схема БД
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE units (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL UNIQUE,
    short_name TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE vehicles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    unit_id UUID NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
    brand TEXT NOT NULL,
    vehicle_type TEXT NOT NULL,
    plate TEXT NOT NULL,
    fuel_type TEXT NOT NULL DEFAULT 'ДТ',
    tank_capacity NUMERIC(10,2) NOT NULL CHECK (tank_capacity > 0),
    odometer_start NUMERIC(12,1) NOT NULL DEFAULT 0,
    initial_fuel NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (initial_fuel >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (unit_id, plate)
);
CREATE INDEX idx_vehicles_unit ON vehicles(unit_id);
CREATE INDEX idx_vehicles_active ON vehicles(is_active) WHERE is_active = TRUE;

CREATE TABLE fuel_orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_number TEXT NOT NULL,
    order_date DATE NOT NULL,
    season TEXT NOT NULL CHECK (season IN ('summer', 'winter')),
    valid_from DATE NOT NULL,
    valid_to DATE,
    document_url TEXT,
    description TEXT,
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_fuel_orders_valid ON fuel_orders(valid_from, valid_to);

CREATE TABLE fuel_norms (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES fuel_orders(id) ON DELETE CASCADE,
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    work_type TEXT NOT NULL CHECK (work_type IN ('shift', 'pump', 'no_pump', 'mileage')),
    norm NUMERIC(10,4) NOT NULL CHECK (norm >= 0),
    unit TEXT NOT NULL CHECK (unit IN ('л/смена', 'л/мин', 'л/100км')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (order_id, vehicle_id, work_type)
);

CREATE TABLE users_profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    unit_id UUID REFERENCES units(id) ON DELETE SET NULL,
    role TEXT NOT NULL DEFAULT 'driver' CHECK (role IN ('admin', 'chief', 'driver')),
    full_name TEXT,
    phone TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE trips (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
    trip_date DATE NOT NULL,
    work_description TEXT NOT NULL,
    distance NUMERIC(10,1) NOT NULL DEFAULT 0 CHECK (distance >= 0),
    pump_min NUMERIC(8,1) NOT NULL DEFAULT 0 CHECK (pump_min >= 0),
    no_pump_min NUMERIC(8,1) NOT NULL DEFAULT 0 CHECK (no_pump_min >= 0),
    shift_duty_min NUMERIC(8,1) NOT NULL DEFAULT 0 CHECK (shift_duty_min >= 0),
    odometer NUMERIC(12,1) NOT NULL CHECK (odometer >= 0),
    fuel_filled NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (fuel_filled >= 0),
    fuel_used NUMERIC(10,2),
    fuel_used_manual BOOLEAN NOT NULL DEFAULT FALSE,
    fuel_used_reason TEXT,
    fuel_left NUMERIC(10,2),
    applied_order_id UUID REFERENCES fuel_orders(id),
    applied_season TEXT,
    season_override TEXT CHECK (season_override IS NULL OR season_override IN ('summer', 'winter')),
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID REFERENCES auth.users(id)
);
CREATE INDEX idx_trips_vehicle_date ON trips(vehicle_id, trip_date);

CREATE TABLE closed_periods (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    unit_id UUID NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    year INTEGER NOT NULL CHECK (year >= 2000 AND year <= 2100),
    month INTEGER NOT NULL CHECK (month >= 1 AND month <= 12),
    closed_by UUID REFERENCES auth.users(id),
    closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    notes TEXT,
    UNIQUE (unit_id, year, month)
);

CREATE TABLE audit_log (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    table_name TEXT NOT NULL,
    record_id UUID NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
    old_data JSONB,
    new_data JSONB,
    changed_fields TEXT[],
    user_id UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION get_season_for_date(p_date DATE)
RETURNS TEXT LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF EXTRACT(MONTH FROM p_date) IN (11, 12, 1, 2, 3) THEN
        RETURN 'winter';
    ELSE
        RETURN 'summer';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION get_active_fuel_order(p_date DATE, p_season TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql STABLE AS $$
DECLARE v_order_id UUID;
BEGIN
    SELECT id INTO v_order_id FROM fuel_orders
    WHERE valid_from <= p_date AND (valid_to IS NULL OR valid_to >= p_date)
      AND (p_season IS NULL OR season = p_season)
    ORDER BY valid_from DESC, order_date DESC LIMIT 1;
    RETURN v_order_id;
END;
$$;

CREATE OR REPLACE FUNCTION calculate_fuel_used(
    p_vehicle_id UUID, p_trip_date DATE, p_distance NUMERIC,
    p_pump_min NUMERIC, p_no_pump_min NUMERIC, p_shift_duty_min NUMERIC,
    p_season TEXT DEFAULT NULL
)
RETURNS TABLE (fuel_used NUMERIC, order_id UUID, season TEXT)
LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_season TEXT; v_order_id UUID;
    v_norm_shift NUMERIC := 0; v_norm_pump NUMERIC := 0;
    v_norm_no_pump NUMERIC := 0; v_norm_mileage NUMERIC := 0;
    v_unit_shift TEXT; v_total NUMERIC := 0;
BEGIN
    IF p_season IN ('summer', 'winter') THEN v_season := p_season;
    ELSE v_season := get_season_for_date(p_trip_date); END IF;
    v_order_id := get_active_fuel_order(p_trip_date, v_season);
    IF v_order_id IS NULL THEN
        v_order_id := get_active_fuel_order(p_trip_date, NULL);
        IF v_order_id IS NOT NULL THEN
            SELECT season INTO v_season FROM fuel_orders WHERE id = v_order_id;
        END IF;
    END IF;
    IF v_order_id IS NULL THEN
        RETURN QUERY SELECT 0::NUMERIC, NULL::UUID, v_season; RETURN;
    END IF;
    SELECT COALESCE(MAX(CASE WHEN work_type = 'shift' THEN norm END), 0),
           COALESCE(MAX(CASE WHEN work_type = 'pump' THEN norm END), 0),
           COALESCE(MAX(CASE WHEN work_type = 'no_pump' THEN norm END), 0),
           COALESCE(MAX(CASE WHEN work_type = 'mileage' THEN norm END), 0),
           MAX(CASE WHEN work_type = 'shift' THEN unit END)
    INTO v_norm_shift, v_norm_pump, v_norm_no_pump, v_norm_mileage, v_unit_shift
    FROM fuel_norms WHERE order_id = v_order_id AND vehicle_id = p_vehicle_id;
    IF p_shift_duty_min > 0 AND v_norm_shift > 0 THEN
        IF v_unit_shift = 'л/мин' THEN v_total := v_total + (p_shift_duty_min * v_norm_shift);
        ELSE v_total := v_total + v_norm_shift; END IF;
    END IF;
    v_total := v_total + (p_pump_min * v_norm_pump) + (p_no_pump_min * v_norm_no_pump);
    IF v_norm_mileage > 0 AND p_distance > 0 THEN
        v_total := v_total + (p_distance / 100.0 * v_norm_mileage);
    END IF;
    RETURN QUERY SELECT ROUND(v_total, 2), v_order_id, v_season;
END;
$$;

CREATE OR REPLACE FUNCTION get_previous_fuel_left(
    p_vehicle_id UUID, p_trip_date DATE, p_exclude_trip_id UUID DEFAULT NULL
)
RETURNS NUMERIC LANGUAGE plpgsql STABLE AS $$
DECLARE v_prev_left NUMERIC; v_initial NUMERIC;
BEGIN
    SELECT fuel_left INTO v_prev_left FROM trips
    WHERE vehicle_id = p_vehicle_id
      AND (trip_date < p_trip_date OR (trip_date = p_trip_date AND (p_exclude_trip_id IS NULL OR id < p_exclude_trip_id)))
      AND (p_exclude_trip_id IS NULL OR id != p_exclude_trip_id)
    ORDER BY trip_date DESC, created_at DESC LIMIT 1;
    IF v_prev_left IS NOT NULL THEN RETURN v_prev_left; END IF;
    SELECT initial_fuel INTO v_initial FROM vehicles WHERE id = p_vehicle_id;
    RETURN COALESCE(v_initial, 0);
END;
$$;

CREATE OR REPLACE FUNCTION trg_trips_calculate_fuel()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE v_calc RECORD; v_prev_left NUMERIC; v_tank_capacity NUMERIC; v_season_param TEXT;
BEGIN
    v_season_param := NEW.season_override;
    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NOT NEW.fuel_used_manual) THEN
        SELECT * INTO v_calc FROM calculate_fuel_used(
            NEW.vehicle_id, NEW.trip_date, NEW.distance,
            NEW.pump_min, NEW.no_pump_min, NEW.shift_duty_min, v_season_param);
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
        FROM calculate_fuel_used(NEW.vehicle_id, NEW.trip_date, NEW.distance,
            NEW.pump_min, NEW.no_pump_min, NEW.shift_duty_min, v_season_param);
    END IF;
    v_prev_left := get_previous_fuel_left(NEW.vehicle_id, NEW.trip_date,
        CASE WHEN TG_OP = 'UPDATE' THEN NEW.id ELSE NULL END);
    NEW.fuel_left := ROUND(v_prev_left + COALESCE(NEW.fuel_filled, 0) - COALESCE(NEW.fuel_used, 0), 2);
    SELECT tank_capacity INTO v_tank_capacity FROM vehicles WHERE id = NEW.vehicle_id;
    IF NEW.fuel_left < 0 THEN
        RAISE EXCEPTION 'Остаток топлива не может быть отрицательным (получено: %)', NEW.fuel_left;
    END IF;
    IF NEW.fuel_left > v_tank_capacity THEN
        RAISE EXCEPTION 'Остаток топлива (%.2f л) превышает ёмкость бака (%.2f л)', NEW.fuel_left, v_tank_capacity;
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

CREATE TRIGGER trips_before_insert_update
    BEFORE INSERT OR UPDATE ON trips FOR EACH ROW
    EXECUTE FUNCTION trg_trips_calculate_fuel();

CREATE OR REPLACE FUNCTION trg_trips_no_delete()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Удаление записей журнала выездов запрещено. Используйте редактирование.';
END;
$$;
CREATE TRIGGER trips_prevent_delete BEFORE DELETE ON trips FOR EACH ROW
    EXECUTE FUNCTION trg_trips_no_delete();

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
        SELECT array_agg(key) INTO v_changed FROM jsonb_each(v_new) n
        JOIN jsonb_each(v_old) o ON n.key = o.key
        WHERE n.value IS DISTINCT FROM o.value AND n.key NOT IN ('updated_at', 'updated_by');
        INSERT INTO audit_log (table_name, record_id, action, old_data, new_data, changed_fields, user_id)
        VALUES ('trips', NEW.id, 'UPDATE', v_old, v_new, v_changed, v_user_id);
        RETURN NEW;
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER trips_audit AFTER INSERT OR UPDATE ON trips FOR EACH ROW
    EXECUTE FUNCTION trg_audit_trips();

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := NOW(); RETURN NEW; END;
$$;
CREATE TRIGGER units_updated_at BEFORE UPDATE ON units FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER vehicles_updated_at BEFORE UPDATE ON vehicles FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER fuel_orders_updated_at BEFORE UPDATE ON fuel_orders FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER users_profiles_updated_at BEFORE UPDATE ON users_profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    INSERT INTO public.users_profiles (id, role, full_name)
    VALUES (NEW.id, 'driver', COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email));
    RETURN NEW;
END;
$$;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW
    EXECUTE FUNCTION handle_new_user();

CREATE OR REPLACE VIEW v_trips_detailed AS
SELECT t.*, v.brand, v.vehicle_type, v.plate, v.fuel_type, v.tank_capacity, v.unit_id,
       u.name AS unit_name, fo.order_number AS applied_order_number,
       fo.order_date AS applied_order_date, p.full_name AS created_by_name
FROM trips t
JOIN vehicles v ON v.id = t.vehicle_id
JOIN units u ON u.id = v.unit_id
LEFT JOIN fuel_orders fo ON fo.id = t.applied_order_id
LEFT JOIN users_profiles p ON p.id = t.created_by;
