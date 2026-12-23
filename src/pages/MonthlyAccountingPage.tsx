import { useEffect, useMemo, useState, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Fuel, Gauge, Info, RefreshCw, Save, AlertTriangle, RotateCcw } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { fmtNum, normalizePlate } from '@/lib/vehicleCard'
import type {
  ControlPointWarningIssue,
  ControlPointWarnings,
  MonthlyControlPoint,
} from '@/types/database'
import SearchCombobox, { type ComboOption } from '@/components/SearchCombobox'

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

const MONTH_NAMES = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']

const monthLabel = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return m >= 1 && m <= 12 ? `${MONTH_NAMES[m - 1]} ${y}` : month
}

const fmtInput = (v: unknown): string => {
  const n = Number(v)
  return Number.isFinite(n) ? String(n) : '0'
}

const fmtValue = (v: unknown, digits = 2): string => {
  const n = Number(v)
  return Number.isFinite(n) ? fmtNum(n, digits) : '—'
}

/** Знаковое отклонение факт − расчёт: «+0.45», «−4.68», «0.00». */
const fmtDelta = (value: number, unit: string, minDigits = 2, maxDigits = 3): string => {
  if (!Number.isFinite(value)) return `— ${unit}`
  const rounded = Math.round(value * 1000) / 1000
  if (Math.abs(rounded) < 0.0005) {
    return `${(0).toFixed(minDigits)} ${unit}`
  }
  let text = Math.abs(rounded).toFixed(maxDigits).replace(/0+$/, '')
  if (text.endsWith('.')) text = text.slice(0, -1)
  const [intPart, fracPart = ''] = text.split('.')
  const frac = fracPart.padEnd(minDigits, '0')
  const body = frac ? `${intPart}.${frac}` : intPart
  return `${rounded > 0 ? '+' : '−'}${body} ${unit}`
}

const fmtDateTime = (iso: string | null): string => {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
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
  const [points, setPoints] = useState<Record<string, MonthlyControlPoint>>({})
  const [warnings, setWarnings] = useState<ControlPointWarningIssue[]>([])
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [fixingPoints, setFixingPoints] = useState(false)

  // Фильтр по подразделению
  const [filterUnitId, setFilterUnitId] = useState('')
  const [units, setUnits] = useState<{ id: string; name: string }[]>([])
  // Поиск по госномеру (доступен всем)
  const [plateQuery, setPlateQuery] = useState('')

  const canFilterUnits = isAdmin
  const canEnsureCurrent = Boolean(profile?.is_active) && month === currentMonthValue()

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
        setPoints({})
        setWarnings([])
        setDrafts({})
        return
      }

      const curStart = monthStart(month)
      const [pointsResult, warningsResult] = await Promise.all([
        supabase.rpc('get_monthly_control_points', {
          p_month: curStart,
          p_vehicle_ids: ids,
        }),
        supabase.rpc('get_unfixed_control_warnings', {
          p_month: curStart,
        }),
      ])
      if (pointsResult.error) throw pointsResult.error
      if (warningsResult.error) {
        console.warn('Не удалось проверить контрольные точки:', warningsResult.error)
      }

      const pointsList = Array.isArray(pointsResult.data)
        ? (pointsResult.data as unknown as MonthlyControlPoint[])
        : []
      const pointMap: Record<string, MonthlyControlPoint> = {}
      for (const point of pointsList) {
        if (point?.vehicle_id) pointMap[point.vehicle_id] = point
      }

      const warningData = warningsResult.error
        ? null
        : (warningsResult.data as unknown as ControlPointWarnings | null)
      setWarnings(Array.isArray(warningData?.issues) ? warningData.issues : [])

      setDrafts(current => {
        const nextDrafts: Record<string, Draft> = {}
        for (const vehicle of list) {
          const point = pointMap[vehicle.id]
          const calcFuel = Number(point?.opening_fuel_calculated ?? vehicle.initial_fuel ?? 0)
          const calcOdometer = Number(point?.opening_odometer_calculated ?? vehicle.odometer_start ?? 0)
          const openingFuel = point ? Number(point.opening_fuel) : calcFuel
          const openingOdometer = point ? Number(point.opening_odometer) : calcOdometer
          const fresh: Draft = {
            openingFuel: fmtInput(openingFuel),
            openingOdometer: fmtInput(openingOdometer),
            notes: point?.notes ?? '',
            openingFuelManual: Boolean(point?.opening_fuel_manual),
            openingOdometerManual: Boolean(point?.opening_odometer_manual),
          }
          const existing = current[vehicle.id]
          if (existing && !point?.has_balance) {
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
      setPoints(pointMap)
    } catch (error: any) {
      console.error(error)
      toast.error(`Не удалось загрузить месячный учёт: ${error.message ?? 'ошибка'}`)
    } finally {
      setLoading(false)
      setRefreshing(false)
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

  // Фильтр по номеру: работает и для водителей, и для администраторов
  const visibleVehicles = useMemo(() => {
    const q = normalizePlate(plateQuery)
    if (!q) return vehicles
    return vehicles.filter(
      v => normalizePlate(v.plate).includes(q) || normalizePlate(v.brand).includes(q),
    )
  }, [vehicles, plateQuery])

  // Варианты выпадающего списка для поиска по номеру
  const vehicleOptions = useMemo<ComboOption[]>(() =>
    vehicles.map(v => ({
      value: v.id,
      label: v.plate,
      sublabel: [v.brand, v.unit?.short_name || v.unit?.name].filter(Boolean).join(' · ') || undefined,
    })), [vehicles])

  const updateNotes = (vehicleId: string, value: string) => {
    setDrafts(current => ({ ...current, [vehicleId]: { ...(current[vehicleId] ?? EMPTY_DRAFT), notes: value } }))
  }

  const setOpeningField = (
    vehicleId: string,
    field: 'openingFuel' | 'openingOdometer',
    value: string,
    calculated: number,
  ) => {
    const parsed = parseFloat(value)
    const manual = !Number.isFinite(parsed) || Math.abs(parsed - calculated) > 1e-9
    setDrafts(current => {
      const prev = current[vehicleId] ?? EMPTY_DRAFT
      const patch = field === 'openingFuel'
        ? { openingFuel: value, openingFuelManual: manual }
        : { openingOdometer: value, openingOdometerManual: manual }
      return { ...current, [vehicleId]: { ...prev, ...patch } }
    })
  }

  const resetOpeningField = (
    vehicleId: string,
    field: 'openingFuel' | 'openingOdometer',
    calculated: number,
  ) => {
    setDrafts(current => {
      const prev = current[vehicleId] ?? EMPTY_DRAFT
      const patch = field === 'openingFuel'
        ? { openingFuel: fmtInput(calculated), openingFuelManual: false }
        : { openingOdometer: fmtInput(calculated), openingOdometerManual: false }
      return { ...current, [vehicleId]: { ...prev, ...patch } }
    })
  }

  const save = async (vehicle: Vehicle) => {
    const draft = drafts[vehicle.id]
    if (!draft) { toast.error('Черновик не загружен, обновите страницу'); return }
    const point = points[vehicle.id]
    const calcFuel = Number(point?.opening_fuel_calculated ?? vehicle.initial_fuel ?? 0)
    const calcOdometer = Number(point?.opening_odometer_calculated ?? vehicle.odometer_start ?? 0)
    const inputFuel = Number(draft.openingFuel)
    const inputOdometer = Number(draft.openingOdometer)
    if (!Number.isFinite(inputFuel) || inputFuel < 0 || !Number.isFinite(inputOdometer) || inputOdometer < 0) {
      toast.error('Начальные значения должны быть нулём или положительными числами'); return
    }
    const actualFuel = draft.openingFuelManual ? inputFuel : calcFuel
    const actualOdometer = draft.openingOdometerManual ? inputOdometer : calcOdometer
    if (vehicle.tank_capacity != null && actualFuel > Number(vehicle.tank_capacity)) {
      toast.error(`Начальный остаток больше ёмкости бака (${vehicle.tank_capacity} л)`); return
    }
    setSavingId(vehicle.id)
    try {
      const payload = {
        vehicle_id: vehicle.id,
        month_start: monthStart(month),
        opening_fuel: actualFuel,
        opening_odometer: actualOdometer,
        opening_fuel_manual: draft.openingFuelManual,
        opening_odometer_manual: draft.openingOdometerManual,
        notes: draft.notes.trim() || null,
        updated_by: profile?.id ?? null,
        ...(point?.balance_id ? { id: point.balance_id } : { created_by: profile?.id ?? null }),
      }
      const { error } = await supabase.from('vehicle_monthly_balances')
        .upsert(payload as unknown as {
          vehicle_id: string
          month_start: string
          opening_fuel: number
          opening_odometer: number
          opening_fuel_manual: boolean
          opening_odometer_manual: boolean
          notes: string | null
          updated_by: string | null
          id?: string
          created_by?: string | null
        }, { onConflict: 'vehicle_id,month_start' })
      if (error) { toast.error(`Не удалось сохранить: ${error.message}`); return }
      toast.success(
        `${vehicle.plate}: сохранено. Отклонение: ${fmtDelta(actualFuel - calcFuel, 'л')} · ${fmtDelta(actualOdometer - calcOdometer, 'км', 0, 3)}`,
      )
      await load(true)
    } catch (error: any) {
      console.error(error)
      toast.error(`Не удалось сохранить: ${error.message ?? 'ошибка'}`)
    } finally {
      setSavingId(null)
    }
  }

  const ensureControlPoints = async () => {
    setFixingPoints(true)
    try {
      const { data, error } = await supabase.rpc('ensure_monthly_control_points', {
        p_month: monthStart(month),
      })
      if (error) { toast.error(`Не удалось зафиксировать: ${error.message}`); return }
      const result = data as { fixed?: number; skipped?: boolean; reason?: string } | null
      if (result?.skipped) {
        const reasons: Record<string, string> = {
          no_access: 'Нет доступа к фиксации контрольных точек',
          not_current: 'Автофиксация доступна только для текущего месяца',
        }
        toast.error(reasons[result.reason ?? ''] ?? 'Фиксация недоступна')
        return
      }
      const fixed = Number(result?.fixed ?? 0)
      toast.success(fixed > 0 ? `Зафиксировано контрольных точек: ${fixed}` : 'Все контрольные точки уже зафиксированы')
      await load(true)
    } catch (error: any) {
      console.error(error)
      toast.error(`Не удалось зафиксировать: ${error.message ?? 'ошибка'}`)
    } finally {
      setFixingPoints(false)
    }
  }

  const totalClosing = visibleVehicles.reduce((sum, v) => {
    const point = points[v.id]
    const draft = drafts[v.id]
    if (point && point.trips_count > 0) return sum + Number(point.closing_fuel ?? 0)
    const opening = parseFloat(draft?.openingFuel ?? '')
    if (Number.isFinite(opening)) return sum + opening
    return sum + Number(point?.closing_fuel ?? 0)
  }, 0)

  const warningDescription = (issue: ControlPointWarningIssue): string => {
    if (issue.current_unfixed && issue.prev_unfixed) {
      return `${issue.plate} — контрольные точки этого и прошлого месяца не зафиксированы`
    }
    if (issue.current_unfixed) {
      return `${issue.plate} — контрольная точка на 1-е число не зафиксирована`
    }
    return `${issue.plate} — контрольная точка прошлого месяца не зафиксирована`
  }

  if (loading) return <div className="flex justify-center py-12"><div className="w-10 h-10 border-4 border-primary-200 border-t-primary-700 rounded-full animate-spin" /></div>

  return <div className="space-y-4">
    <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
      <div className="xl:flex-1 xl:min-w-0">
        <h2 className="page-title mb-1">Месячный учёт</h2>
        <p className="text-sm text-gray-500 dark:text-[#b3a49e]">Контрольные точки на 1-е число: расчёт, фактическое значение и отклонение</p>
      </div>
      <div className="flex flex-wrap xl:flex-nowrap gap-2 items-center xl:shrink-0">
        <SearchCombobox
          wrapperClassName="w-full sm:w-56"
          value={plateQuery}
          onChange={setPlateQuery}
          onSelect={(o) => setPlateQuery(o.label)}
          options={vehicleOptions}
          placeholder="Поиск по номеру..."
          ariaLabel="Поиск по номеру машины"
          emptyText="Машина не найдена"
          clearable
        />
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

    <div className="card bg-primary-50 border border-primary-100 flex items-start gap-3 dark:bg-[#2a1a18] dark:border-[#4a2a26]">
      <Info className="text-primary-700 dark:text-[#ffb4a8] shrink-0 mt-0.5" size={19} />
      <p className="text-sm text-primary-900 dark:text-[#f3dfdb]">Контрольная точка на 1-е число фиксируется автоматически в 00:00 по расчётному остатку топлива и спидометру. Ручной ввод — только коррекция: сохраняются расчётное и фактическое значения и отклонение, а дальнейшая цепочка выездов идёт от фактического значения. Закрытые месяцы не изменяются.</p>
    </div>

    {warnings.length > 0 && (
      <div className="card flex items-start gap-3 border border-amber-200 bg-amber-50 dark:border-[#6b5420] dark:bg-[#3a2a12]">
        <AlertTriangle className="text-amber-700 dark:text-[#ffdb92] shrink-0 mt-0.5" size={19} />
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <div className="text-sm font-semibold text-amber-900 dark:text-[#ffe6b3]">Контрольная точка не зафиксирована</div>
            <p className="mt-1 text-xs text-amber-800 dark:text-[#ffdb92]">
              В {monthLabel(month)} уже есть выезды, но контрольная точка не зафиксирована и не скорректирована вручную: {warnings.map(warningDescription).join('; ')}. Это предупреждение не блокирует работу — сохраните карточку машины или зафиксируйте точку по расчёту.
            </p>
          </div>
          {canEnsureCurrent && (
            <button type="button" className="btn-secondary !min-h-[36px] !px-3 text-xs" onClick={ensureControlPoints} disabled={fixingPoints}>
              {fixingPoints ? 'Фиксация…' : 'Зафиксировать текущий месяц по расчёту'}
            </button>
          )}
        </div>
      </div>
    )}

    <div className="card flex items-center justify-between gap-3">
      <div><div className="text-xs uppercase tracking-wide text-gray-500 dark:text-[#b3a49e]">Остаток топлива по последним выездам</div><div className="text-2xl font-extrabold text-gray-900 dark:text-[#faf6f4]">{fmtNum(totalClosing)} л</div></div>
      <div className="text-right"><div className="text-xs text-gray-500 dark:text-[#b3a49e]">Отчётный период</div><div className="font-bold capitalize dark:text-[#faf6f4]">{monthLabel(month)}</div></div>
    </div>

    {visibleVehicles.length === 0 ? <div className="card text-center text-gray-500 dark:text-[#b3a49e] py-10">
      <div>{vehicles.length === 0 ? 'Нет доступной техники' : 'Ничего не найдено по заданному фильтру'}</div>
      {vehicles.length > 0 && (plateQuery || filterUnitId) && (
        <button type="button" className="btn-secondary mt-3 !px-3" onClick={() => { setPlateQuery(''); setFilterUnitId('') }}>Сбросить фильтры</button>
      )}
    </div> : <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
      {visibleVehicles.map(vehicle => {
        const draft = drafts[vehicle.id] ?? EMPTY_DRAFT
        const point = points[vehicle.id]
        const fixed = Boolean(point?.fixed)
        const calcFuel = Number(point?.opening_fuel_calculated ?? vehicle.initial_fuel ?? 0)
        const calcOdometer = Number(point?.opening_odometer_calculated ?? vehicle.odometer_start ?? 0)
        const actualFuelInput = parseFloat(draft.openingFuel)
        const actualOdometerInput = parseFloat(draft.openingOdometer)
        const fuelDelta = Number.isFinite(actualFuelInput) ? actualFuelInput - calcFuel : 0
        const odometerDelta = Number.isFinite(actualOdometerInput) ? actualOdometerInput - calcOdometer : 0
        const hasTrips = Boolean(point && point.trips_count > 0)
        const closingFuel = hasTrips
          ? Number(point?.closing_fuel ?? 0)
          : (Number.isFinite(actualFuelInput) ? actualFuelInput : calcFuel)
        const closingOdometer = hasTrips
          ? Number(point?.closing_odometer ?? 0)
          : (Number.isFinite(actualOdometerInput) ? actualOdometerInput : calcOdometer)
        const editable = canEditVehicle(vehicle)
        const tripCount = point?.trips_count ?? 0
        return <section key={vehicle.id} id={`vehicle-${vehicle.id}`} className={`card space-y-3 ${highlightId === vehicle.id ? 'ring-2 ring-primary-400' : ''}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-bold text-gray-900 dark:text-[#faf6f4]">{vehicle.plate} · {vehicle.brand}</div>
              <div className="text-xs text-gray-500 dark:text-[#b3a49e]">{vehicle.unit?.short_name || vehicle.unit?.name || ''}</div>
            </div>
            <div className="text-right shrink-0">
              <span className={`text-xs rounded-full px-2.5 py-1 font-semibold whitespace-nowrap ${fixed ? 'bg-green-100 text-green-800 dark:bg-[#143524] dark:text-[#86efac]' : 'bg-amber-100 text-amber-800 dark:bg-[#4a3514] dark:text-[#ffdb92]'}`}>{fixed ? 'Зафиксировано' : 'Не зафиксировано'}</span>
              {fixed && point?.fixed_at && <div className="mt-1 text-[10px] text-gray-400 dark:text-[#9b8c86]">точка: {fmtDateTime(point.fixed_at)}</div>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 space-y-2 dark:border-[#332c29] dark:bg-[#241f1c]">
              <div className="flex items-center justify-between gap-2">
                <span className="label flex items-center gap-2 !mb-0"><Fuel size={15} /> Топливо на 1-е число, л</span>
                {draft.openingFuelManual && <span className="text-[10px] font-bold uppercase rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 dark:bg-[#4a3514] dark:text-[#ffdb92]">коррекция</span>}
              </div>
              <input
                className="input"
                aria-label={`Фактический остаток топлива на 1-е число, ${vehicle.plate}`}
                type="number"
                min="0"
                step="0.001"
                value={draft.openingFuel}
                disabled={!editable}
                onChange={e => setOpeningField(vehicle.id, 'openingFuel', e.target.value, calcFuel)}
              />
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-gray-500 dark:text-[#b3a49e]">
                <span>Расчёт: <b className="tabular-nums text-gray-700 dark:text-[#ded2cc]">{fmtValue(calcFuel, 2)}</b> л</span>
                <span>Отклонение: <b className={`tabular-nums ${Math.abs(fuelDelta) < 0.0005 ? 'text-gray-500 dark:text-[#b3a49e]' : 'text-amber-700 dark:text-[#ffdb92]'}`}>{fmtDelta(fuelDelta, 'л')}</b></span>
              </div>
              {(draft.openingFuelManual || Math.abs(fuelDelta) >= 0.0005) && editable && (
                <button type="button" className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary-700 underline dark:text-[#ffa294]" onClick={() => resetOpeningField(vehicle.id, 'openingFuel', calcFuel)}>
                  <RotateCcw size={12} /> сбросить к расчётному
                </button>
              )}
            </div>

            <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 space-y-2 dark:border-[#332c29] dark:bg-[#241f1c]">
              <div className="flex items-center justify-between gap-2">
                <span className="label flex items-center gap-2 !mb-0"><Gauge size={15} /> Спидометр на 1-е число, км</span>
                {draft.openingOdometerManual && <span className="text-[10px] font-bold uppercase rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 dark:bg-[#4a3514] dark:text-[#ffdb92]">коррекция</span>}
              </div>
              <input
                className="input"
                aria-label={`Фактический спидометр на 1-е число, ${vehicle.plate}`}
                type="number"
                min="0"
                step="0.001"
                value={draft.openingOdometer}
                disabled={!editable}
                onChange={e => setOpeningField(vehicle.id, 'openingOdometer', e.target.value, calcOdometer)}
              />
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-gray-500 dark:text-[#b3a49e]">
                <span>Расчёт: <b className="tabular-nums text-gray-700 dark:text-[#ded2cc]">{fmtValue(calcOdometer, Number.isInteger(calcOdometer) ? 0 : 2)}</b> км</span>
                <span>Отклонение: <b className={`tabular-nums ${Math.abs(odometerDelta) < 0.0005 ? 'text-gray-500 dark:text-[#b3a49e]' : 'text-amber-700 dark:text-[#ffdb92]'}`}>{fmtDelta(odometerDelta, 'км', 0, 3)}</b></span>
              </div>
              {(draft.openingOdometerManual || Math.abs(odometerDelta) >= 0.0005) && editable && (
                <button type="button" className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary-700 underline dark:text-[#ffa294]" onClick={() => resetOpeningField(vehicle.id, 'openingOdometer', calcOdometer)}>
                  <RotateCcw size={12} /> сбросить к расчётному
                </button>
              )}
            </div>
          </div>

          <label className="block"><span className="label">Примечание</span><input className="input" value={draft.notes} disabled={!editable} onChange={e => updateNotes(vehicle.id, e.target.value)} placeholder="Например: контрольный замер на 1-е число" /></label>

          <div className="grid grid-cols-2 gap-3 rounded-xl bg-gray-50 p-3 dark:bg-[#241f1c]">
            <div>
              <div className="text-xs text-gray-500 dark:text-[#b3a49e]">Остаток на конец месяца</div>
              <div className="font-bold text-gray-900 dark:text-[#faf6f4]">{fmtNum(closingFuel)} л</div>
              <div className="text-[11px] text-gray-400 dark:text-[#9b8c86]">{hasTrips && point?.last_trip_date ? `По выезду ${point.last_trip_date}` : tripCount > 0 ? 'Выездов пока нет' : 'Выездов пока нет'}</div>
            </div>
            <div>
              <div className="text-xs text-gray-500 dark:text-[#b3a49e]">Спидометр на конец месяца</div>
              <div className="font-bold text-gray-900 dark:text-[#faf6f4]">{fmtNum(closingOdometer, 0)} км</div>
              <div className="text-[11px] text-gray-400 dark:text-[#9b8c86]">{hasTrips && point?.last_trip_date ? `По выезду ${point.last_trip_date}` : 'Пока без изменений'}</div>
            </div>
          </div>

          {editable && <div className="flex justify-end"><button type="button" className="btn-primary flex items-center gap-2" onClick={() => save(vehicle)} disabled={savingId === vehicle.id}><Save size={16} />{savingId === vehicle.id ? 'Сохранение…' : 'Сохранить и пересчитать'}</button></div>}
        </section>
      })}
    </div>}

    <div className="text-xs text-gray-400 text-center dark:text-[#9b8c86]">
      {visibleVehicles.length !== vehicles.length && <>Показано машин: {visibleVehicles.length} из {vehicles.length}. </>}
      Данные за {monthLabel(month)}. Конечные показатели берутся из последнего зарегистрированного выезда месяца.
    </div>
  </div>
}
