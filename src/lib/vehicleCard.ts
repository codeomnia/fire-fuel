import { supabase } from '@/lib/supabase'
import type { MonthOpeningSave, Vehicle, VehicleCard, VehicleCardTrip } from '@/types/database'

export const MONTH_NAMES = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
]

export function currentMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return m >= 1 && m <= 12 ? `${MONTH_NAMES[m - 1]} ${y}` : month
}

export function monthBounds(month: string): { start: string; next: string } {
  const [y, m] = month.split('-').map(Number)
  const start = `${y}-${String(m).padStart(2, '0')}-01`
  const d = new Date(Date.UTC(y, m, 1))
  const next = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`
  return { start, next }
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Госномер без пробелов: в базе «МВД 411», в карточках Excel — «МВД411». */
export function normalizePlate(plate: string): string {
  return plate.replace(/\s+/g, '').toUpperCase()
}

export function plural(n: number, forms: [string, string, string]): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return forms[0]
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return forms[1]
  return forms[2]
}

/**
 * Округление половины вверх (как ROUND в PostgreSQL), без ошибок
 * двоичной арифметики: 2,545 → 2,55, 1,005 → 1,01.
 */
export function roundFuel(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return value
  const sign = value < 0 ? -1 : 1
  const abs = Math.abs(value)
  const [mantissa, exp = '0'] = String(abs).split('e')
  const shifted = Number(`${mantissa}e${Number(exp) + decimals}`)
  const rounded = Math.round(shifted)
  const [rm, re = '0'] = String(rounded).split('e')
  const result = sign * Number(`${rm}e${Number(re) - decimals}`)
  return result === 0 ? 0 : result
}

/**
 * Остаток в баке как в базе и эксплуатационной карточке:
 * K = ROUND(K_prev + заправлено − израсходовано, 2).
 * Заправка и расход участвуют точными, округляется только остаток.
 * toPrecision(15) убирает двоичный «хвост» сложения перед округлением,
 * чтобы 100,09 − 5,025 давало 95,07, как в ROUND(NUMERIC) базы.
 */
export function calcFuelLeft(start: number, filled: number, used: number): number {
  const exact = Number((Number(start) + Number(filled) - Number(used)).toPrecision(15))
  return roundFuel(exact, 2)
}

/**
 * Формат чисел как в эксплуатационной карточке: литры и километры —
 * два знака после запятой. Расход хранится точным, остаток — до сотых;
 * округление при показе совпадает с округлением в базе.
 */
export function fmtNum(value: number | null | undefined, digits = 2): string {
  if (value == null || Number.isNaN(value)) return '—'
  return roundFuel(Number(value), digits).toLocaleString('ru-RU', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

export function fmtDate(value: string): string {
  const [y, m, d] = value.slice(0, 10).split('-')
  return d && m && y ? `${d}.${m}.${y}` : value
}

/** Точность ручного ввода и показа чисел в карточке. */
export type InputPrecision = 2 | 3

const PRECISION_KEY = 'fire-fuel.input-precision'

export function parsePrecision(value: string | null): InputPrecision | null {
  if (value === '2') return 2
  if (value === '3') return 3
  return null
}

export function loadPrecision(): InputPrecision {
  if (typeof window === 'undefined') return 2
  try {
    return window.localStorage.getItem(PRECISION_KEY) === '3' ? 3 : 2
  } catch {
    return 2
  }
}

export function savePrecision(precision: InputPrecision): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(PRECISION_KEY, String(precision))
  } catch {
    /* приватный режим — настройка просто не запомнится */
  }
}

/** Округление ручного ввода до выбранной точности. */
export function roundTo(value: number, precision: InputPrecision): number {
  if (!Number.isFinite(value)) return 0
  const factor = precision === 3 ? 1000 : 100
  return Math.round((value + 1e-9) * factor) / factor
}

export function seasonOf(date: string): 'summer' | 'winter' {
  const m = Number(date.slice(5, 7))
  return m >= 4 && m <= 10 ? 'summer' : 'winter'
}

export function seasonLabel(season: 'summer' | 'winter'): string {
  return season === 'winter' ? 'зимний (ноя–мар)' : 'летний (апр–окт)'
}

/** Ошибка вызова функции карточек в базе (показывается пользователю). */
export type RpcError = {
  code: string | null
  message: string
  details?: string | null
  hint?: string | null
}

export type CardsResult = {
  cards: Record<string, VehicleCard>
  /** true — данные пришли одной функцией из базы, false — запасной режим */
  viaRpc: boolean
  /** Текст ошибки вызова функции карточек (null, если вызова не было) */
  error?: RpcError | null
}

/**
 * Загружает карточки всех машин за месяц.
 * Основной путь — одна функция vehicle_cards_month (после применения миграции).
 * Если функции в базе ещё нет, работает запасной режим: выезды месяца и месячные
 * остатки собираются обычными запросами.
 */
export async function loadVehicleCards(vehicleIds: string[], month: string): Promise<CardsResult> {
  if (vehicleIds.length === 0) return { cards: {}, viaRpc: false, error: null }

  const { data, error } = await supabase.rpc('vehicle_cards_month', {
    p_vehicle_ids: vehicleIds,
    // дату передаём полной: параметр функции объявлен как DATE
    p_month: `${month}-01`,
  })

  if (!error && Array.isArray(data)) {
    const rawCards = data as unknown as VehicleCard[]

    // Ручная фиксация заправки хранится в месячном балансе. Дочитываем её
    // отдельно, чтобы карточка не зависела от версии RPC в базе.
    const manualIds = rawCards
      .filter((c) => c?.vehicle_id && c.filled_manual)
      .map((c) => c.vehicle_id)
    const manualFilled = new Map<string, number>()
    if (manualIds.length > 0) {
      const { start } = monthBounds(month)
      const { data: balances } = await supabase
        .from('vehicle_monthly_balances')
        .select('vehicle_id, month_fuel_filled')
        .in('vehicle_id', manualIds)
        .eq('month_start', start)
      for (const row of (balances ?? []) as { vehicle_id: string; month_fuel_filled: number | null }[]) {
        if (row.vehicle_id) manualFilled.set(row.vehicle_id, Number(row.month_fuel_filled ?? 0))
      }
    }

    const cards: Record<string, VehicleCard> = {}
    for (const raw of rawCards) {
      if (raw && raw.vehicle_id) {
        cards[raw.vehicle_id] = normalizeCard(raw, manualFilled.get(raw.vehicle_id))
      }
    }
    return { cards, viaRpc: true, error: null }
  }

  const rpcError: RpcError = {
    code: error?.code ?? null,
    message: error?.message ?? 'Неизвестная ошибка вызова функции карточек',
    details: error?.details ?? null,
    hint: error?.hint ?? null,
  }
  console.warn('vehicle_cards_month недоступна, запасной режим:', rpcError)
  const cards = await loadCardsFallback(vehicleIds, month)
  return { cards, viaRpc: false, error: rpcError }
}

type BalanceRow = {
  id: string
  vehicle_id: string
  month_start: string
  opening_fuel: number
  opening_odometer: number
  opening_fuel_manual: boolean
  opening_odometer_manual: boolean
  month_fuel_filled: number | null
  month_fuel_filled_manual: boolean
}

/**
 * Сумма топлива по строкам без промежуточного округления — как в строке
 * «Итого» эксплуатационной карточки: SUM(заправлено), SUM(точный расход).
 * toPrecision(15) убирает двоичный «хвост» сложения, не меняя значения строк.
 */
function sumFuelExact(trips: VehicleCardTrip[], field: 'fuel_filled' | 'fuel_used'): number {
  const total = trips.reduce((sum, t) => sum + Number(t[field] ?? 0), 0)
  return Number.isFinite(total) ? Number(total.toPrecision(15)) : total
}

/**
 * Итоги карточки — сумма точных значений по строкам, как в эксплуатационной
 * карточке. Остаток при этом, как и в карточке, округляется до сотых в каждой
 * строке: K = ROUND(K_prev + заправлено − израсходовано, 2).
 */
function normalizeCard(card: VehicleCard, manualFilledValue?: number): VehicleCard {
  const trips = Array.isArray(card.trips) ? card.trips : []
  const filledAuto = sumFuelExact(trips, 'fuel_filled')
  const usedTotal = sumFuelExact(trips, 'fuel_used')
  const filledManualValue = manualFilledValue ?? Number(card.filled_total ?? 0)
  return {
    ...card,
    filled_auto: filledAuto,
    filled_total: card.filled_manual ? filledManualValue : filledAuto,
    used_total: usedTotal,
  }
}

async function loadCardsFallback(
  vehicleIds: string[],
  month: string
): Promise<Record<string, VehicleCard>> {
  const { start, next } = monthBounds(month)

  const [tripsRes, balancesRes, vehiclesRes] = await Promise.all([
    supabase
      .from('v_trips_detailed')
      .select('*')
      .in('vehicle_id', vehicleIds)
      .gte('trip_date', start)
      .lt('trip_date', next),
    supabase
      .from('vehicle_monthly_balances')
      .select('*')
      .in('vehicle_id', vehicleIds)
      .eq('month_start', start),
    supabase
      .from('vehicles')
      .select('id, plate, brand, vehicle_type, fuel_type, tank_capacity, unit_id, unit:units(name)')
      .in('id', vehicleIds),
  ])

  const vehicles = (vehiclesRes.data ?? []) as unknown as (Vehicle & {
    unit?: { name: string } | null
  })[]
  const trips = (tripsRes.data ?? []) as unknown as (VehicleCardTrip & {
    vehicle_id: string
  })[]
  const balances = (balancesRes.data ?? []) as unknown as BalanceRow[]

  const balanceByVehicle = new Map(balances.map((b) => [b.vehicle_id, b]))
  const tripsByVehicle = new Map<string, VehicleCardTrip[]>()
  for (const t of trips) {
    const list = tripsByVehicle.get(t.vehicle_id) ?? []
    list.push(t)
    tripsByVehicle.set(t.vehicle_id, list)
  }

  // Для машин без месячной записи начало берём из предыдущего выезда.
  const withoutBalance = vehicles.filter((v) => !balanceByVehicle.has(v.id))
  const previous = await Promise.all(
    withoutBalance.map(async (v) => {
      const [fuelRes, odoRes] = await Promise.all([
        supabase.rpc('get_previous_fuel_left', { p_vehicle_id: v.id, p_trip_date: start }),
        supabase.rpc('get_previous_odometer', { p_vehicle_id: v.id, p_trip_date: start }),
      ])
      return {
        id: v.id,
        fuel: Number(fuelRes.data ?? 0),
        odometer: Number(odoRes.data ?? 0),
      }
    })
  )
  const previousByVehicle = new Map(previous.map((p) => [p.id, p]))

  const cards: Record<string, VehicleCard> = {}
  for (const v of vehicles) {
    const own = (tripsByVehicle.get(v.id) ?? []).sort((a, b) =>
      a.trip_date === b.trip_date
        ? a.created_at.localeCompare(b.created_at)
        : a.trip_date.localeCompare(b.trip_date)
    )
    const balance = balanceByVehicle.get(v.id)
    const prev = previousByVehicle.get(v.id)
    const last = own.length > 0 ? own[own.length - 1] : null

    const filledAuto = sumFuelExact(own, 'fuel_filled')
    const usedTotal = sumFuelExact(own, 'fuel_used')
    const kmTotal = own.reduce((sum, t) => sum + Number(t.distance ?? 0), 0)
    const minutesTotal = own.reduce(
      (sum, t) =>
        sum + Number(t.pump_min ?? 0) + Number(t.no_pump_min ?? 0) + Number(t.shift_duty_min ?? 0),
      0
    )

    const openingFuel = Number(balance?.opening_fuel ?? prev?.fuel ?? 0)
    const openingOdometer = Number(balance?.opening_odometer ?? prev?.odometer ?? 0)
    const filledManual = Boolean(balance?.month_fuel_filled_manual)

    cards[v.id] = {
      vehicle_id: v.id,
      plate: v.plate,
      brand: v.brand,
      vehicle_type: v.vehicle_type,
      fuel_type: v.fuel_type,
      tank_capacity: v.tank_capacity == null ? null : Number(v.tank_capacity),
      unit_name: v.unit?.name ?? '',
      balance_id: balance?.id ?? null,
      has_opening: Boolean(balance),
      opening_fuel: openingFuel,
      opening_odometer: openingOdometer,
      opening_fuel_manual: Boolean(balance?.opening_fuel_manual),
      opening_odometer_manual: Boolean(balance?.opening_odometer_manual),
      filled_auto: filledAuto,
      filled_total: filledManual ? Number(balance?.month_fuel_filled ?? 0) : filledAuto,
      filled_manual: filledManual,
      used_total: usedTotal,
      km_total: kmTotal,
      minutes_total: minutesTotal,
      closing_fuel: Number(last?.fuel_left ?? openingFuel),
      closing_odometer: Number(last?.odometer ?? openingOdometer),
      last_trip_date: last?.trip_date ?? null,
      trips_count: own.length,
      trips: own,
    }
  }

  return cards
}

/** Остаток топлива и спидометр перед выездом (точные значения базы). */
export async function fetchPreviousState(
  vehicleId: string,
  tripDate: string
): Promise<{ fuel: number; odometer: number }> {
  const [fuelRes, odoRes] = await Promise.all([
    supabase.rpc('get_previous_fuel_left', { p_vehicle_id: vehicleId, p_trip_date: tripDate }),
    supabase.rpc('get_previous_odometer', { p_vehicle_id: vehicleId, p_trip_date: tripDate }),
  ])
  return {
    fuel: Number(fuelRes.data ?? 0),
    odometer: Number(odoRes.data ?? 0),
  }
}

/**
 * Сохраняет контрольные точки месяца.
 * scope 'current' — текущий отчётный месяц, scope 'next' — месяц, следующий за ним.
 */
export async function saveMonthOpening(
  vehicleId: string,
  month: string,
  payload: MonthOpeningSave,
  userId: string | null,
  balanceId?: string | null
): Promise<{ error: string | null }> {
  const target = payload.scope === 'next' ? shiftMonth(month, 1) : month
  const { start } = monthBounds(target)

  const row: Record<string, unknown> = {
    vehicle_id: vehicleId,
    month_start: start,
    updated_by: userId,
  }
  // id передаём только для текущего месяца: для следующего месяца запись может ещё не существовать
  if (payload.scope === 'current' && balanceId) row.id = balanceId
  else row.created_by = userId

  if (payload.openingFuel != null) {
    row.opening_fuel = payload.openingFuel
    row.opening_fuel_manual = true
  }
  if (payload.openingOdometer != null) {
    row.opening_odometer = payload.openingOdometer
    row.opening_odometer_manual = true
  }
  if (payload.monthFuelFilled != null) {
    row.month_fuel_filled = payload.monthFuelFilled
    row.month_fuel_filled_manual = payload.monthFuelFilledManual ?? true
  }

  const { error } = await supabase
    .from('vehicle_monthly_balances')
    .upsert(row as never, { onConflict: 'vehicle_id,month_start' })

  return { error: error ? error.message : null }
}
