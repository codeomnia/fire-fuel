import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import type { Vehicle } from '@/types/database'
import toast from 'react-hot-toast'
import { Save, RefreshCw, Fuel, Gauge, Info } from 'lucide-react'

type MonthBalance = {
  id?: string
  vehicle_id: string
  month_start: string
  opening_fuel: number
  opening_odometer: number
  notes: string | null
  opening_fuel_manual: boolean
  opening_odometer_manual: boolean
}
type TripSummary = { vehicle_id: string; trip_date: string; fuel_left: number | null; odometer: number | null }
type Draft = { openingFuel: string; openingOdometer: string; notes: string; openingFuelManual: boolean; openingOdometerManual: boolean }

const money = (value: number | null | undefined) => value == null ? '—' : `${Number(value).toFixed(2)} л`
const km = (value: number | null | undefined) => value == null ? '—' : `${Number(value).toLocaleString('ru-RU')} км`
const monthStart = (value: string) => `${value}-01`
const previousMonth = (value: string) => {
  const [year, month] = value.split('-').map(Number)
  const date = new Date(year, month - 2, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}
const monthLabel = (value: string) => new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, 1)
  .toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })

export default function MonthlyAccountingPage() {
  const { profile, isAdmin } = useAuth()
  const canEdit = isAdmin || ['upo_chief', 'chief', 'deputy'].includes(profile?.role ?? '')
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [balances, setBalances] = useState<Record<string, MonthBalance>>({})
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [trips, setTrips] = useState<TripSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async (quiet = false) => {
    if (!profile) return
    if (quiet) setRefreshing(true); else setLoading(true)
    try {
      let vehicleQuery = supabase.from('vehicles').select('*, unit:units(*)').eq('is_active', true).order('plate')
      if (!isAdmin && profile.role !== 'upo_chief' && profile.unit_id) vehicleQuery = vehicleQuery.eq('unit_id', profile.unit_id)
      const { data: vehicleData, error: vehicleError } = await vehicleQuery
      if (vehicleError) throw vehicleError
      const list = (vehicleData ?? []) as Vehicle[]
      setVehicles(list)
      if (!list.length) { setBalances({}); setDrafts({}); setTrips([]); return }

      const ids = list.map(v => v.id)
      const start = monthStart(month)
      const nextDate = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)
      const endExclusive = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}-01`
      const prevStart = monthStart(previousMonth(month))

      const [balanceResult, tripResult, prevBalanceResult, prevTripResult, olderTripResult] = await Promise.all([
        supabase.from('vehicle_monthly_balances').select('*').in('vehicle_id', ids).eq('month_start', start),
        supabase.from('trips').select('vehicle_id, trip_date, fuel_left, odometer').in('vehicle_id', ids).gte('trip_date', start).lt('trip_date', endExclusive).order('trip_date').order('created_at'),
        supabase.from('vehicle_monthly_balances').select('*').in('vehicle_id', ids).eq('month_start', prevStart),
        supabase.from('trips').select('vehicle_id, trip_date, fuel_left, odometer').in('vehicle_id', ids).gte('trip_date', prevStart).lt('trip_date', start).order('trip_date', { ascending: false }).order('created_at', { ascending: false }),
        supabase.from('trips').select('vehicle_id, trip_date, fuel_left, odometer').in('vehicle_id', ids).lt('trip_date', prevStart).order('trip_date', { ascending: false }).order('created_at', { ascending: false }),
      ])
      if (balanceResult.error) throw balanceResult.error
      if (tripResult.error) throw tripResult.error
      if (prevBalanceResult.error) throw prevBalanceResult.error
      if (prevTripResult.error) throw prevTripResult.error
      if (olderTripResult.error) throw olderTripResult.error

      const currentMap: Record<string, MonthBalance> = {}
      for (const row of balanceResult.data ?? []) currentMap[row.vehicle_id] = row as MonthBalance
      const prevBalances = new Map((prevBalanceResult.data ?? []).map((r: any) => [r.vehicle_id, r]))
      const prevTrips = new Map<string, TripSummary>()
      for (const t of prevTripResult.data ?? []) if (!prevTrips.has(t.vehicle_id)) prevTrips.set(t.vehicle_id, t as TripSummary)
      const olderTrips = new Map<string, TripSummary>()
      for (const t of olderTripResult.data ?? []) if (!olderTrips.has(t.vehicle_id)) olderTrips.set(t.vehicle_id, t as TripSummary)
      const monthTrips = (tripResult.data ?? []) as TripSummary[]
      const nextDrafts: Record<string, Draft> = {}

      for (const vehicle of list) {
        const saved = currentMap[vehicle.id]
        const previousTrip = prevTrips.get(vehicle.id)
        const olderTrip = olderTrips.get(vehicle.id)
        const previousBalance = prevBalances.get(vehicle.id) as MonthBalance | undefined
        const openingFuel = saved?.opening_fuel ?? previousTrip?.fuel_left ?? previousBalance?.opening_fuel ?? olderTrip?.fuel_left ?? vehicle.initial_fuel ?? 0
        const openingOdometer = saved?.opening_odometer ?? previousTrip?.odometer ?? previousBalance?.opening_odometer ?? olderTrip?.odometer ?? vehicle.odometer_start ?? 0
        nextDrafts[vehicle.id] = {
          openingFuel: String(openingFuel ?? 0),
          openingOdometer: String(openingOdometer ?? 0),
          notes: saved?.notes ?? '',
          openingFuelManual: saved?.opening_fuel_manual ?? false,
          openingOdometerManual: saved?.opening_odometer_manual ?? false,
        }
      }
      setBalances(currentMap)
      setDrafts(nextDrafts)
      setTrips(monthTrips)
    } catch (error: any) {
      console.error(error)
      toast.error(`Не удалось загрузить месячный учёт: ${error.message ?? 'ошибка'}`)
    } finally {
      setLoading(false); setRefreshing(false)
    }
  }, [profile, isAdmin, month])

  useEffect(() => { load() }, [load])

  const tripByVehicle = useMemo(() => {
    const result: Record<string, TripSummary> = {}
    for (const trip of trips) result[trip.vehicle_id] = trip
    return result
  }, [trips])

  const updateNotes = (vehicleId: string, value: string) => {
    setDrafts(current => ({ ...current, [vehicleId]: { ...current[vehicleId], notes: value } }))
  }

  const save = async (vehicle: Vehicle) => {
    const draft = drafts[vehicle.id]
    const openingFuel = Number(draft?.openingFuel)
    const openingOdometer = Number(draft?.openingOdometer)
    if (!Number.isFinite(openingFuel) || openingFuel < 0 || !Number.isFinite(openingOdometer) || openingOdometer < 0) {
      toast.error('Начальные значения должны быть нулём или положительными числами'); return
    }
    if (vehicle.tank_capacity != null && openingFuel > Number(vehicle.tank_capacity)) {
      toast.error(`Начальный остаток больше ёмкости бака (${vehicle.tank_capacity} л)`); return
    }
    setSavingId(vehicle.id)
    const payload = {
      vehicle_id: vehicle.id, month_start: monthStart(month),
      opening_fuel: openingFuel, opening_odometer: openingOdometer,
      opening_fuel_manual: draft.openingFuelManual, opening_odometer_manual: draft.openingOdometerManual,
      notes: draft.notes.trim() || null, updated_by: profile?.id,
      ...(balances[vehicle.id]?.id ? { id: balances[vehicle.id].id } : { created_by: profile?.id }),
    }
    const { error } = await supabase.from('vehicle_monthly_balances')
      .upsert(payload, { onConflict: 'vehicle_id,month_start' })
    setSavingId(null)
    if (error) { toast.error(`Не удалось сохранить: ${error.message}`); return }
    toast.success(`${vehicle.plate}: начальные показатели сохранены. Выезды пересчитаны.`)
    await load(true)
  }

  const totalClosing = vehicles.reduce((sum, v) => {
    const last = tripByVehicle[v.id]
    const draft = drafts[v.id]
    return sum + Number(last?.fuel_left ?? draft?.openingFuel ?? 0)
  }, 0)

  if (loading) return <div className="flex justify-center py-12"><div className="w-10 h-10 border-4 border-primary-200 border-t-primary-700 rounded-full animate-spin" /></div>

  return <div className="space-y-4">
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div>
        <h2 className="page-title mb-1">Месячный учёт</h2>
        <p className="text-sm text-gray-500">Начальные остатки топлива и показания спидометра по каждой машине</p>
      </div>
      <div className="flex gap-2 items-center">
        <input aria-label="Отчётный месяц" type="month" className="input max-w-48" value={month} onChange={e => setMonth(e.target.value)} />
        <button type="button" className="btn-secondary !px-3" onClick={() => load(true)} disabled={refreshing} title="Обновить"><RefreshCw size={17} className={refreshing ? 'animate-spin' : ''} /></button>
      </div>
    </div>

    <div className="card bg-primary-50 border border-primary-100 flex items-start gap-3">
      <Info className="text-primary-700 shrink-0 mt-0.5" size={19} />
      <p className="text-sm text-primary-900">Если для месяца ещё нет записи, начальные показатели подставляются из последнего выезда предыдущего месяца. После сохранения они становятся контрольной точкой для расчёта выездов этого месяца. Исправление начальных данных запускает пересчёт последующих выездов.</p>
    </div>

    <div className="card flex items-center justify-between gap-3">
      <div><div className="text-xs uppercase tracking-wide text-gray-500">Остаток топлива по последним выездам</div><div className="text-2xl font-extrabold text-gray-900">{totalClosing.toFixed(2)} л</div></div>
      <div className="text-right"><div className="text-xs text-gray-500">Отчётный период</div><div className="font-bold capitalize">{monthLabel(month)}</div></div>
    </div>

    {vehicles.length === 0 ? <div className="card text-center text-gray-500 py-10">Нет доступной техники</div> : <div className="space-y-3">
      {vehicles.map(vehicle => {
        const draft = drafts[vehicle.id] ?? { openingFuel: '0', openingOdometer: '0', notes: '', openingFuelManual: false, openingOdometerManual: false }
        const last = tripByVehicle[vehicle.id]
        const closingFuel = last?.fuel_left ?? Number(draft.openingFuel || 0)
        const closingOdometer = last?.odometer ?? Number(draft.openingOdometer || 0)
        const saved = !!balances[vehicle.id]
        return <section key={vehicle.id} className="card space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><div className="font-bold text-gray-900">{vehicle.plate} · {vehicle.brand}</div><div className="text-xs text-gray-500">{vehicle.unit?.short_name || vehicle.unit?.name || ''}</div></div>
            <span className={`text-xs rounded-full px-2.5 py-1 font-semibold ${saved ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>{saved ? 'Сохранено' : 'Предварительно'}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block"><span className="label flex items-center gap-2"><Fuel size={15} /> Остаток топлива на 1-е число, л {draft.openingFuelManual && <span className="text-amber-700">· вручную</span>}</span><input className="input" type="number" min="0" step="0.01" value={draft.openingFuel} disabled={!canEdit} onChange={e => setDrafts(current => ({ ...current, [vehicle.id]: { ...current[vehicle.id], openingFuel: e.target.value, openingFuelManual: true } }))} /></label>
            <label className="block"><span className="label flex items-center gap-2"><Gauge size={15} /> Спидометр на начало месяца, км {draft.openingOdometerManual && <span className="text-amber-700">· вручную</span>}</span><input className="input" type="number" min="0" step="0.1" value={draft.openingOdometer} disabled={!canEdit} onChange={e => setDrafts(current => ({ ...current, [vehicle.id]: { ...current[vehicle.id], openingOdometer: e.target.value, openingOdometerManual: true } }))} /></label>
          </div>
          <label className="block"><span className="label">Примечание</span><input className="input" value={draft.notes} disabled={!canEdit} onChange={e => updateNotes(vehicle.id, e.target.value)} placeholder="Например: контрольный замер на 1-е число" /></label>
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-gray-50 p-3">
            <div><div className="text-xs text-gray-500">Остаток на конец месяца</div><div className="font-bold text-gray-900">{money(closingFuel)}</div><div className="text-[11px] text-gray-400">{last ? `По выезду ${last.trip_date}` : 'Выездов пока нет'}</div></div>
            <div><div className="text-xs text-gray-500">Спидометр на конец месяца</div><div className="font-bold text-gray-900">{km(closingOdometer)}</div><div className="text-[11px] text-gray-400">{last ? `По выезду ${last.trip_date}` : 'Пока без изменений'}</div></div>
          </div>
          {canEdit && <div className="flex justify-end"><button type="button" className="btn-primary flex items-center gap-2" onClick={() => save(vehicle)} disabled={savingId === vehicle.id}><Save size={16} />{savingId === vehicle.id ? 'Сохранение…' : 'Сохранить и пересчитать'}</button></div>}
        </section>
      })}
    </div>}
    {!canEdit && <p className="text-xs text-gray-500 text-center">Просмотр доступен вашей роли. Изменять начальные показатели могут руководители подразделений и администратор.</p>}
    <div className="text-xs text-gray-400 text-center">Данные за {monthLabel(month)}. Конечные показатели берутся из последнего зарегистрированного выезда месяца.</div>
  </div>
}
