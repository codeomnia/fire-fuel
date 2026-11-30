export type UserRole = 'admin' | 'upo_chief' | 'chief' | 'deputy' | 'driver'
export type WorkType = 'city' | 'highway' | 'pump' | 'no_pump'
export type Season = 'summer' | 'winter'
export type FuelUnit = 'л/смена' | 'л/мин' | 'л/100км'

export interface Unit {
  id: string
  name: string
  short_name: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface Vehicle {
  id: string
  unit_id: string
  brand: string
  vehicle_type: string
  plate: string
  fuel_type: string
  tank_capacity: number | null
  odometer_start: number
  initial_fuel: number
  shift_minutes: number | null
  is_active: boolean
  notes: string | null
  created_at: string
  updated_at: string
  // joined
  unit?: Unit
}

export interface FuelOrder {
  id: string
  order_number: string
  order_date: string
  season: Season
  valid_from: string
  valid_to: string | null
  document_url: string | null
  description: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface FuelNorm {
  id: string
  order_id: string
  vehicle_id: string
  work_type: WorkType
  norm: number
  unit: FuelUnit
  created_at: string
}

export interface UserProfile {
  id: string
  unit_id: string | null
  role: UserRole
  full_name: string | null
  phone: string | null
  is_active: boolean
  created_at: string
  updated_at: string
  unit?: Unit
}

export interface Trip {
  id: string
  vehicle_id: string
  trip_date: string
  work_description: string
  city_km: number
  highway_km: number
  distance: number // GENERATED ALWAYS AS (city_km + highway_km) — только чтение
  pump_min: number
  no_pump_min: number
  shift_duty_min: number
  odometer: number
  fuel_filled: number
  fuel_used: number | null
  fuel_used_manual: boolean
  fuel_used_reason: string | null
  fuel_left: number | null
  fuel_left_manual?: boolean
  fuel_left_calculated?: number | null
  applied_order_id: string | null
  applied_season: Season | null
  /** Ручной выбор сезона; null = авто по дате */
  season_override: Season | null
  created_by: string | null
  created_at: string
  updated_at: string
  updated_by: string | null
  // joined from view
  brand?: string
  vehicle_type?: string
  plate?: string
  fuel_type?: string
  tank_capacity?: number
  unit_id?: string
  unit_name?: string
  applied_order_number?: string
  applied_order_date?: string
  created_by_name?: string
}

export type TripInsert = Omit<
  Trip,
  | 'id'
  | 'distance'
  | 'fuel_used'
  | 'fuel_left'
  | 'fuel_left_calculated'
  | 'applied_order_id'
  | 'applied_season'
  | 'created_at'
  | 'updated_at'
  | 'created_by'
  | 'updated_by'
>

export interface ClosedPeriod {
  id: string
  unit_id: string
  year: number
  month: number
  closed_by: string | null
  closed_at: string
  notes: string | null
}

export interface AuditLog {
  id: string
  table_name: string
  record_id: string
  action: 'INSERT' | 'UPDATE' | 'DELETE'
  old_data: Record<string, unknown> | null
  new_data: Record<string, unknown> | null
  changed_fields: string[] | null
  user_id: string | null
  created_at: string
}

export interface TripFormData {
  vehicle_id: string
  trip_date: string
  work_description: string
  city_km: number
  highway_km: number
  pump_min: number
  no_pump_min: number
  shift_duty_min: number
  odometer: number
  fuel_filled: number
  fuel_used?: number
  fuel_used_manual?: boolean
  fuel_used_reason?: string
  season_override?: Season | null
}

export interface FuelCalcPreview {
  fuel_used: number
  order_id: string | null
  order_number?: string
  season: Season | null
  fuel_left: number
  prev_fuel_left: number
}