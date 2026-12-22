export type UserRole = 'admin' | 'upo_chief' | 'chief' | 'deputy' | 'driver'
export type WorkType = 'city' | 'highway' | 'pump' | 'no_pump' | 'shift' | 'mileage'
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

/** Выезд в составе карточки эксплуатации (страница «Выезд»). */
export interface VehicleCardTrip {
  id: string
  trip_date: string
  work_description: string
  city_km: number
  highway_km: number
  distance: number
  pump_min: number
  no_pump_min: number
  shift_duty_min: number
  odometer: number
  odometer_start: number | null
  fuel_filled: number
  fuel_start: number | null
  fuel_used: number | null
  fuel_left: number | null
  fuel_left_manual: boolean
  fuel_left_calculated: number | null
  fuel_used_manual: boolean
  season_override: Season | null
  applied_order_id: string | null
  applied_season: Season | null
  created_by: string | null
  created_at: string
}

/** Карточка эксплуатации по автомобилю за отчётный месяц. */
export interface VehicleCard {
  vehicle_id: string
  plate: string
  brand: string
  vehicle_type: string
  fuel_type: string
  tank_capacity: number | null
  unit_name: string
  /** Остаток топлива на 1-е число отчётного месяца, л */
  opening_fuel: number
  /** Показания спидометра в начале месяца, км */
  opening_odometer: number
  /** Идентификатор записи месячного учёта (если месяц зафиксирован в базе) */
  balance_id: string | null
  /** true — для машины есть запись месячного учёта */
  has_opening: boolean
  opening_fuel_manual: boolean
  opening_odometer_manual: boolean
  /** Заправлено за месяц по выездам, л */
  filled_auto: number
  /** Заправлено за месяц с учётом ручного значения, л */
  filled_total: number
  filled_manual: boolean
  /** Фактически израсходовано за месяц, л */
  used_total: number
  /** Пройдено за месяц, км */
  km_total: number
  /** Отработано минут за месяц */
  minutes_total: number
  /** Остаток в баке на 1-е число следующего месяца, л */
  closing_fuel: number
  /** Спидометр в конце месяца, км */
  closing_odometer: number
  last_trip_date: string | null
  trips_count: number
  trips: VehicleCardTrip[]
}

/** Данные для сохранения контрольных точек месяца. */
export interface MonthOpeningSave {
  /** 'current' — текущий отчётный месяц, 'next' — следующий месяц */
  scope: 'current' | 'next'
  openingFuel?: number
  openingOdometer?: number
  monthFuelFilled?: number
  monthFuelFilledManual?: boolean
}

/** Контрольная точка месяца по машине (расчётная, фактическая, отклонение). */
export interface MonthlyControlPoint {
  vehicle_id: string
  plate: string
  balance_id: string | null
  has_balance: boolean
  fixed: boolean
  fixed_at: string | null
  notes: string | null
  opening_fuel_calculated: number
  opening_odometer_calculated: number
  opening_fuel: number
  opening_odometer: number
  opening_fuel_manual: boolean
  opening_odometer_manual: boolean
  opening_fuel_delta: number
  opening_odometer_delta: number
  trips_count: number
  closing_fuel: number
  closing_odometer: number
  last_trip_date: string | null
}

/** Одна машина с незафиксированной контрольной точкой. */
export interface ControlPointWarningIssue {
  vehicle_id: string
  plate: string
  trips_count: number
  prev_trips_count: number
  current_unfixed: boolean
  prev_unfixed: boolean
}

/** Ответ проверки незафиксированных контрольных точек. */
export interface ControlPointWarnings {
  month: string
  trips_count: number
  issues: ControlPointWarningIssue[]
}
