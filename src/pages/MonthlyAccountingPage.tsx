import { useEffect, useMemo, useState, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Fuel, Gauge, Info, RefreshCw, Save, Search, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { normalizePlate } from '@/lib/vehicleCard'

type Vehicle = {
  id: string
  plate: string
  brand: string
  unit_id: string | null
  initial_fuel: number | null
  odometer_start: number | null
  tank_capacity: number | null
  unit?: { name: string; short_name: string | null } | null
}

type MonthBalance = {
  id: string
  vehicle_id: string
  month_start: string
  opening_fuel: number
  opening_odometer: number
  opening_fuel_manual: boolean
  opening_odometer_manual: boolean
  notes: string | null
}

type TripSummary = {
  id: string
  vehicle_id: string
  trip_date: string
  fuel_left: number | null
  odometer: number
}

type Draft = {
  openingFuel: string
  openingOdometer: string
  notes: string
  openingFuelManual: boolean
  openingOdometerManual: boolean
}

const EMPTY_DRAFT: Draft = {
  openingFuel: '',
  openingOdometer: '',
  notes: '',
  openingFuelManual: false,
  openingOdometerManual: false,
}

const currentMonthValue = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

const monthStart = (month: string) => `${month}-01`

const monthShift = (month: string, delta: number) => {
  const [y, m] = month.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

const MONTH_NAMES = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']

const monthLabel = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return m >= 1 && m <= 12 ? `${MONTH_NAMES[m - 1]} ${y}` : month
}

const fmtNum = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export default function MonthlyBalance() {
  const { profile, isAdmin, accessibleUnitIds } = useAuth()
  const [searchParams] = useSearchParams()
  const paramMonth = searchParams.get('month')
  const paramVehicle = searchParams.get('vehicle')
  const [month, setMonth] = useState(() =>
    paramMonth && /^\d{4}-\d{2}$/.test(paramMonth) ? paramMonth : currentMonthValue(),
  )
  const [highlightId, setHighlightId] = useState<string | null>(paramVehicle)
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [balances, setBalances] = useState<Record<string, MonthBalance>>({})
  const [trips, setTrips] = useState<TripSummary[]>([])
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [savingId, setSavingId] = useState<string | null>(null)

  // Фильтр по подразделению
  const [filterUnitId, setFilterUnitId] = useState('')
  const [units, setUnits] = useState<{ id: string; name: string }[]>([])
  // Поиск по госномеру (доступен всем)
  const [plateQuery, setPlateQuery] = useState('')

  const canFilterUnits = isAdmin

  useEffect(() => {
    if (!canFilterUnits) {
      setUnits([])
      setFilterUnitId('')
      return
    }
    supabase
      .from('units')
      .select('id, name')
      .eq('is_active', true)
      .order('name')
      .then(({ data }) => setUnits(data ?? []))
  }, [canFilterUnits])

  const canEditVehicle = (vehicle: { unit_id?: string | null }) => {
    if (isAdmin) return true
    if (!vehicle.unit_id) return false
    return accessibleUnitIds.includes(vehicle.unit_id)
  }

  const load = useCallback(async (silent = false) => {
    if (!profile) return
    if (silent) setRefreshing(true)
    else setLoading(true)
    try {
      let listQuery = supabase
        .from('vehicles')
        .select('id, plate, brand, unit_id, initial_fuel, odometer_start, tank_capacity, unit:units(name, short_name)')
        .eq('is_active', true)
        .order('plate')

      if (!isAdmin && accessibleUnitIds.length > 0) {
        listQuery = listQuery.in('unit_id', accessibleUnitIds)
      }
      if (isAdmin && filterUnitId) {
        listQuery = listQuery.eq('unit_id', filterUnitId)
      }

      const vehiclesResult = await listQuery
      if (vehiclesResult.error) throw vehiclesResult.error
      const list = (vehiclesResult.data as unknown as Vehicle[]) ?? []
      setVehicles(list)
      const ids = list.map(v => v.id)
      if (ids.length === 0) {
        setBalances({})
        setTrips([])
        setDrafts({})
        return
      }

      const curStart = monthStart(month)
      const prevMonth = monthShift(month, -1)
      const prevStart = monthStart(prevMonth)
      const olderMonth = monthShift(month, -2)
      const olderStart = monthStart(olderMonth)

      const [balanceResult, tripResult, prevBalanceResult, prevTripResult, olderTripResult] = await Promise.all([
        supabase.from('vehicle_monthly_balances').select('id, vehicle_id, month_start, opening_fuel, opening_odometer, opening_fuel_manual, opening_odometer_manual, notes').eq('month_start', curStart).in('vehicle_id', ids),
        supabase.from('trips').select('id, vehicle_id, trip_date, fuel_left, odometer').gte('trip_date', curStart).lt('trip_date', monthStart(monthShift(month, 1))).in('vehicle_id', ids).order('trip_date', { ascending: false }).order('created_at', { ascending: false }),
        supabase.from('vehicle_monthly_balances').select('vehicle_id, opening_fuel, opening_odometer').eq('month_start', prevStart).in('vehicle_id', ids),
        supabase.from('trips').select('vehicle_id, trip_date, fuel_left, odometer').gte('trip_date', prevStart).lt('trip_date', curStart).in('vehicle_id', ids).order('trip_date', { ascending: false }).order('created_at', { ascending: false }),
        supabase.from('trips').select('vehicle_id, trip_date, fuel_left, odometer').gte('trip_date', olderStart).lt('trip_date', prevStart).in('vehicle_id', ids).order('trip_date', { ascending: false }).order('created_at', { ascending: false }),
      ])
      if (balanceResult.error) throw balanceResult.error
      if (tripResult.error) throw tripResult.error
      if (prevBalanceResult.error) throw prevBalanceResult.error
      if (prevTripResult.error) throw prevTripResult.error
      if (olderTripResult.error) throw olderTripResult.error

      const currentMap: Record<string, MonthBalance> = {}
      for (const row of (balanceResult.data ?? [])) currentMap[row.vehicle_id] = row as MonthBalance
      const prevBalances = new Map(((prevBalanceResult.data ?? []) as any[]).map((r) => [r.vehicle_id, r]))
      const prevTrips = new Map<string, TripSummary>()
      for (const t of (prevTripResult.data ?? [])) if (!prevTrips.has(t.vehicle_id)) prevTrips.set(t.vehicle_id, t as TripSummary)
      const olderTrips = new Map<string, TripSummary>()
      for (const t of (olderTripResult.data ?? [])) if (!olderTrips.has(t.vehicle_id)) olderTrips.set(t.vehicle_id, t as TripSummary)
      const monthTrips = (tripResult.data ?? []) as TripSummary[]

      setDrafts(current => {
        const nextDrafts: Record<string, Draft> = {}
        for (const vehicle of list) {
          const saved = currentMap[vehicle.id]
          const previousTrip = prevTrips.get(vehicle.id)
          const olderTrip = olderTrips.get(vehicle.id)
          const previousBalance = prevBalances.get(vehicle.id) as MonthBalance | undefined
          const openingFuel = saved?.opening_fuel ?? previousTrip?.fuel_left ?? previousBalance?.opening_fuel ?? olderTrip?.fuel_left ?? vehicle.initial_fuel ?? 0
          const openingOdometer = saved?.opening_odometer ?? previousTrip?.odometer ?? previousBalance?.opening_odometer ?? olderTrip?.odometer ?? vehicle.odometer_start ?? 0
          const fresh: Draft = {
            openingFuel: String(openingFuel ?? 0),
            openingOdometer: String(openingOdometer ?? 0),
            notes: saved?.notes ?? '',
            openingFuelManual: saved?.opening_fuel_manual ?? false,
            openingOdometerManual: saved?.opening_odometer_manual ?? false,
          }
          const existing = current[vehicle.id]
          if (existing && !saved) {
            nextDrafts[vehicle.id] = {
              ...fresh,
              openingFuel: existing.openingFuelManual ? existing.openingFuel : fresh.openingFuel,
              openingOdometer: existing.openingOdometerManual ? existing.openingOdometer : fresh.openingOdometer,
              notes: existing.notes || fresh.notes,
              openingFuelManual: existing.openingFuelManual,
              openingOdometerManual: existing.openingOdometerManual,
            }
          } else {
            nextDrafts[vehicle.id] = fresh
          }
        }
        return nextDrafts
      })
      setBalances(currentMap)
      setTrips(monthTrips)
    } catch (error: any) {
      console.error(error)
      toast.error(`Не удалось загрузить месячный учёт: ${error.message ?? 'ошибка'}`)
    } finally {
      setLoading(false); setRefreshing(false)
    }
  }, [profile, isAdmin, month, filterUnitId, accessibleUnitIds])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (!highlightId || loading) return
    const el = document.getElementById(`vehicle-${highlightId}`)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const timer = setTimeout(() => setHighlightId(null), 5000)
    return () => clearTimeout(timer)
  }, [highlightId, loading, vehicles.length])

  const tripByVehicle = useMemo(() => {
    const result: Record<string, TripSummary> = {}
    for (const trip of trips) result[trip.vehicle_id] = trip
    return result
  }, [trips])

  // Фильтр по номеру: работает и для водителей, и для администраторов
  const visibleVehicles = useMemo(() => {
    const q = normalizePlate(plateQuery)
    if (!q) return vehicles
    return vehicles.filter(
      v => normalizePlate(v.plate).includes(q) || normalizePlate(v.brand).includes(q),
    )
  }, [vehicles, plateQuery])

  const updateNotes = (vehicleId: string, value: string) => {
    setDrafts(current => ({ ...current, [vehicleId]: { ...(current[vehicleId] ?? EMPTY_DRAFT), notes: value } }))
  }

  const save = async (vehicle: Vehicle) => {
    const draft = drafts[vehicle.id]
    if (!draft) { toast.error('Черновик не загружен, обновите страницу'); return }
    const openingFuel = Number(draft.openingFuel)
    const openingOdometer = Number(draft.openingOdometer)
    if (!Number.isFinite(openingFuel) || openingFuel < 0 || !Number.isFinite(openingOdometer) || openingOdometer < 0) {
      toast.error('Начальные значения должны быть нулём или положительными числами'); return
    }
    if (vehicle.tank_capacity != null && openingFuel > Number(vehicle.tank_capacity)) {
      toast.error(`Начальный остаток больше ёмкости бака (${vehicle.tank_capacity} л)`); return
    }
    setSavingId(vehicle.id)
    try {
      const payload = {
        vehicle_id: vehicle.id, month_start: monthStart(month),
        opening_fuel: openingFuel, opening_odometer: openingOdometer,
        opening_fuel_manual: draft.openingFuelManual, opening_odometer_manual: draft.openingOdometerManual,
        notes: draft.notes.trim() || null, updated_by: profile?.id,
        ...(balances[vehicle.id]?.id ? { id: balances[vehicle.id].id } : { created_by: profile?.id }),
      }
      const { error } = await supabase.from('vehicle_monthly_balances')
        .upsert(payload as unknown as { vehicle_id: string; month_start: string; opening_fuel: number; opening_odometer: number; opening_fuel_manual: boolean; opening_odometer_manual: boolean; notes: string | null; updated_by: string | null; id?: string; created_by?: string }, { onConflict: 'vehicle_id,month_start' })
      if (error) { toast.error(`Не удалось сохранить: ${error.message}`); return }
      toast.success(`${vehicle.plate}: начальные показатели сохранены. Выезды пересчитаны.`)
      await load(true)
    } catch (error: any) {
      console.error(error)
      toast.error(`Не удалось сохранить: ${error.message ?? 'ошибка'}`)
    } finally {
      setSavingId(null)
    }
  }

  const totalClosing = visibleVehicles.reduce((sum, v) => {
    const last = tripByVehicle[v.id]
    const draft = drafts[v.id]
    if (last?.fuel_left != null) return sum + Number(last.fuel_left)
    return sum + fmtNum(draft?.openingFuel)
  }, 0)

  if (loading) return <div className="flex justify-center py-12"><div className="w-10 h-10 border-4 border-primary-200 border-t-primary-700 rounded-full animate-spin" /></div>

  return <div className="space-y-4">
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="sm:flex-1 sm:min-w-0">
        <h2 className="page-title mb-1">Месячный учёт</h2>
        <p className="text-sm text-gray-500">Начальные остатки топлива и показания спидометра по каждой машине</p>
      </div>
      <div className="flex flex-wrap sm:flex-nowrap gap-2 items-center sm:shrink-0">
        <div className="relative w-full sm:w-52">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            aria-label="Поиск по номеру машины"
            className="input pl-9 pr-9"
            placeholder="Поиск по номеру..."
            value={plateQuery}
            onChange={e => setPlateQuery(e.target.value)}
          />
          {plateQuery && (
            <button
              type="button"
              onClick={() => setPlateQuery('')}
              className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-[#332c29] dark:hover:text-[#d6cbc6]"
              aria-label="Сбросить поиск"
            >
              <X size={14} />
            </button>
          )}
        </div>
        {canFilterUnits && (
          <select
            className="input max-w-48"
            value={filterUnitId}
            onChange={e => { setFilterUnitId(e.target.value) }}
            title="Фильтр по подразделению"
          >
            <option value="">Все подразделения</option>
            {units.map(u => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
        )}
        <input aria-label="Отчётный месяц" type="month" className="input max-w-44" value={month} onChange={e => setMonth(e.target.value)} />
        <button type="button" className="btn-secondary !px-3 sm:shrink-0" onClick={() => load(true)} disabled={refreshing} title="Обновить"><RefreshCw size={17} className={refreshing ? 'animate-spin' : ''} /></button>
      </div>
    </div>

    <div className="card bg-primary-50 border border-primary-100 flex items-start gap-3">
      <Info className="text-primary-700 shrink-0 mt-0.5" size={19} />
      <p className="text-sm text-primary-900">Если для месяца ещё нет записи, начальные показатели подставляются из последнего выезда предыдущего месяца. После сохранения они становятся контрольной точкой для расчёта выездов этого месяца. Исправление начальных данных запускает пересчёт последующих выездов и цепочки спидометра.</p>
    </div>

    <div className="card flex items-center justify-between gap-3">
      <div><div className="text-xs uppercase tracking-wide text-gray-500">Остаток топлива по последним выездам</div><div className="text-2xl font-extrabold text-gray-900">{totalClosing.toFixed(2)} л</div></div>
      <div className="text-right"><div className="text-xs text-gray-500">Отчётный период</div><div className="font-bold capitalize">{monthLabel(month)}</div></div>
    </div>

    {visibleVehicles.length === 0 ? <div className="card text-center text-gray-500 py-10">
      <div>{vehicles.length === 0 ? 'Нет доступной техники' : 'Ничего не найдено по заданному фильтру'}</div>
      {vehicles.length > 0 && (plateQuery || filterUnitId) && (
        <button type="button" className="btn-secondary mt-3 !px-3" onClick={() => { setPlateQuery(''); setFilterUnitId('') }}>Сбросить фильтры</button>
      )}
    </div> : <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
      {visibleVehicles.map(vehicle => {
        const draft = drafts[vehicle.id] ?? EMPTY_DRAFT
        const last = tripByVehicle[vehicle.id]
        const closingFuel = last?.fuel_left ?? fmtNum(draft.openingFuel)
        const closingOdometer = last?.odometer ?? fmtNum(draft.openingOdometer)
        const saved = !!balances[vehicle.id]
        return <section key={vehicle.id} id={`vehicle-${vehicle.id}`} className={`card space-y-3 ${highlightId === vehicle.id ? 'ring-2 ring-primary-400' : ''}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><div className="font-bold text-gray-900">{vehicle.plate} · {vehicle.brand}</div><div className="text-xs text-gray-500">{vehicle.unit?.short_name || vehicle.unit?.name || ''}</div></div>
            <span className={`text-xs rounded-full px-2.5 py-1 font-semibold ${saved ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>{saved ? 'Сохранено' : 'Предварительно'}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block"><span className="label flex items-center gap-2"><Fuel size={15} /> Остаток топлива на 1-е число, л {draft.openingFuelManual && <span className="text-amber-700">· вручную</span>}</span><input className="input" type="number" min="0" step="0.001" value={draft.openingFuel} disabled={!canEditVehicle(vehicle)} onChange={e => setDrafts(current => ({ ...current, [vehicle.id]: { ...(current[vehicle.id] ?? EMPTY_DRAFT), openingFuel: e.target.value, openingFuelManual: true } }))} /></label>
            <label className="block"><span className="label flex items-center gap-2"><Gauge size={15} /> Спидометр на начало месяца, км {draft.openingOdometerManual && <span className="text-amber-700">· вручную</span>}</span><input className="input" type="number" min="0" step="0.001" value={draft.openingOdometer} disabled={!canEditVehicle(vehicle)} onChange={e => setDrafts(current => ({ ...current, [vehicle.id]: { ...(current[vehicle.id] ?? EMPTY_DRAFT), openingOdometer: e.target.value, openingOdometerManual: true } }))} /></label>
          </div>
          <label className="block"><span className="label">Примечание</span><input className="input" value={draft.notes} disabled={!canEditVehicle(vehicle)} onChange={e => updateNotes(vehicle.id, e.target.value)} placeholder="Например: контрольный замер на 1-е число" /></label>
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-gray-50 p-3">
            <div><div className="text-xs text-gray-500">Остаток на конец месяца</div><div className="font-bold text-gray-900">{closingFuel.toFixed(2)} л</div><div className="text-[11px] text-gray-400">{last ? `По выезду ${last.trip_date}` : 'Выездов пока нет'}</div></div>
            <div><div className="text-xs text-gray-500">Спидометр на конец месяца</div><div className="font-bold text-gray-900">{closingOdometer.toFixed(0)} км</div><div className="text-[11px] text-gray-400">{last ? `По выезду ${last.trip_date}` : 'Пока без изменений'}</div></div>
          </div>
          {canEditVehicle(vehicle) && <div className="flex justify-end"><button type="button" className="btn-primary flex items-center gap-2" onClick={() => save(vehicle)} disabled={savingId === vehicle.id || !canEditVehicle(vehicle)}><Save size={16} />{savingId === vehicle.id ? 'Сохранение…' : 'Сохранить и пересчитать'}</button></div>}
        </section>
      })}
    </div>}
    
    <div className="text-xs text-gray-400 text-center">
      {visibleVehicles.length !== vehicles.length && <>Показано машин: {visibleVehicles.length} из {vehicles.length}. </>}
      Данные за {monthLabel(month)}. Конечные показатели берутся из последнего зарегистрированного выезда месяца.
    </div>
  </div>
}
