import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { format, parseISO, subDays, subWeeks, subYears, startOfYear } from 'date-fns'
import { ru } from 'date-fns/locale'
import {
  Fuel,
  Droplets,
  Gauge,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  CheckCircle,
  Search,
  ArrowUpDown,
  Building2,
  Car,
} from 'lucide-react'
import toast from 'react-hot-toast'

type Gran = 'day' | 'week' | 'month' | 'year'
type ChartFuel = 'all' | 'diesel' | 'petrol'
type Row = {
  bucket: string
  diesel_used: number
  petrol_used: number
  diesel_filled: number
  petrol_filled: number
  trips: number
}
type Part = {
  id: string
  label: string
  sublabel: string | null
  diesel_used: number
  petrol_used: number
  diesel_filled: number
  petrol_filled: number
  trips: number
}
type LeftInfo = { diesel: number; petrol: number }
type VehRow = {
  vehicle_id: string
  unit_id: string
  unit_name: string
  plate: string
  brand: string
  fuel_type: string | null
  tank_capacity: number | null
  is_active: boolean
  fuel_left: number
}
type FleetRow = { id: string; name: string; active: number }

const EMPTY_INFO: LeftInfo = { diesel: 0, petrol: 0 }

const USED_COLOR = '#e5484d'
const FILLED_COLOR = '#1fa38a'
const DIESEL_COLOR = '#3b82f6'
const DIESEL_FILL_COLOR = '#0ea5e9'
const PETROL_COLOR = '#f59e0b'
const PETROL_FILL_COLOR = '#10b981'

const num = (v: number) => Number(v).toLocaleString('ru-RU', { maximumFractionDigits: 3 })

const TABS: { id: Gran; label: string }[] = [
  { id: 'day', label: 'Сутки' },
  { id: 'week', label: '7 дней' },
  { id: 'month', label: 'Месяц' },
  { id: 'year', label: 'Год' },
]

function range(g: Gran): [Date, Date] {
  const now = new Date()
  if (g === 'day') return [subDays(now, 13), now]
  if (g === 'week') return [subWeeks(now, 11), now]
  if (g === 'month') return [startOfYear(now), now]
  return [subYears(now, 4), now]
}

function bucketLabel(b: string, g: Gran) {
  const d = parseISO(b)
  if (g === 'day' || g === 'week') return format(d, 'dd.MM')
  if (g === 'month') return format(d, 'LLL', { locale: ru })
  return format(d, 'yyyy')
}

function normalizeFuelType(ft: string | null): 'diesel' | 'petrol' {
  if (!ft) return 'diesel'
  const u = ft.toUpperCase()
  return u.includes('ДТ') || u.includes('DT') || u.includes('ДИЗ') ? 'diesel' : 'petrol'
}

function useCountUp(target: number, duration = 700) {
  const [value, setValue] = useState(0)
  const fromRef = useRef(0)
  const rafRef = useRef(0)

  useEffect(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      fromRef.current = target
      setValue(target)
      return
    }
    const start = fromRef.current
    const diff = target - start
    const startTime = performance.now()
    const step = (now: number) => {
      const p = Math.min((now - startTime) / duration, 1)
      const eased = 1 - Math.pow(1 - p, 3)
      const next = start + diff * eased
      fromRef.current = next
      setValue(next)
      if (p < 1) rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(rafRef.current)
  }, [target, duration])

  return value
}

function FuelPairLarge({
  diesel,
  petrol,
  unitSuffix = ' л',
}: {
  diesel: number
  petrol: number
  unitSuffix?: string
}) {
  return (
    <div className="space-y-1.5 mt-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-gray-500">
          <i className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: DIESEL_COLOR }} />
          Дизель
        </span>
        <span className="text-2xl font-extrabold leading-tight tabular-nums" style={{ color: DIESEL_COLOR }}>
          {num(diesel)}
          {unitSuffix}
        </span>
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-gray-500">
          <i className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: PETROL_COLOR }} />
          Бензин
        </span>
        <span className="text-2xl font-extrabold leading-tight tabular-nums" style={{ color: PETROL_COLOR }}>
          {num(petrol)}
          {unitSuffix}
        </span>
      </div>
    </div>
  )
}

function FuelCellLarge({ diesel, petrol }: { diesel: number; petrol: number }) {
  return (
    <div className="space-y-0.5 leading-tight tabular-nums">
      <div className="text-base font-extrabold" style={{ color: DIESEL_COLOR }}>
        <span className="text-[11px] font-bold mr-1 opacity-80">ДТ</span>
        {num(diesel)}
      </div>
      <div className="text-base font-extrabold" style={{ color: PETROL_COLOR }}>
        <span className="text-[11px] font-bold mr-1 opacity-80">Бенз</span>
        {num(petrol)}
      </div>
    </div>
  )
}

function Skeleton({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden="true" />
}

function MiniBar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return (
    <div className="mt-2 h-1.5 w-full rounded-full bg-gray-100 dark:bg-[#332c29] overflow-hidden" aria-hidden="true">
      <div className="soft-bar h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
    </div>
  )
}

function FleetActiveList({ rows }: { rows: FleetRow[] }) {
  if (rows.length < 2) return null
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer font-semibold text-[#8a1c2b]">По подразделениям</summary>
      <ul className="mt-1.5 space-y-1 max-h-40 overflow-auto">
        {rows.map((r) => (
          <li key={r.id} className="flex justify-between gap-2">
            <span className="truncate text-gray-600">{r.name.replace(' по охране', '')}</span>
            <b>{r.active}</b>
          </li>
        ))}
      </ul>
    </details>
  )
}

type SortKey = 'label' | 'diesel_used' | 'petrol_used' | 'diesel_filled' | 'petrol_filled' | 'diesel_left' | 'petrol_left'
type SortDir = 'asc' | 'desc'

export default function StatsPage() {
  const { profile, accessibleUnitIds } = useAuth()
  const global = profile?.role === 'admin' || profile?.role === 'upo_chief'
  const [gran, setGran] = useState<Gran>('month')
  const [chartFuel, setChartFuel] = useState<ChartFuel>('all')
  const [unit, setUnit] = useState('')
  const [units, setUnits] = useState<{ id: string; name: string }[]>([])
  const [series, setSeries] = useState<Row[]>([])
  const [parts, setParts] = useState<Part[]>([])
  const [loading, setLoading] = useState(true)

  const [leftByVehicle, setLeftByVehicle] = useState<Record<string, LeftInfo>>({})
  const [leftByUnit, setLeftByUnit] = useState<Record<string, LeftInfo>>({})
  const [totalDiesel, setTotalDiesel] = useState(0)
  const [totalPetrol, setTotalPetrol] = useState(0)
  const [activeVehicles, setActiveVehicles] = useState(0)
  const [fleet, setFleet] = useState<FleetRow[]>([])
  const [vehRows, setVehRows] = useState<VehRow[]>([])
  const [fuelSplit, setFuelSplit] = useState({
    diesel: { filled: 0, used: 0 },
    petrol: { filled: 0, used: 0 },
  })

  const [sortKey, setSortKey] = useState<SortKey>('diesel_used')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [search, setSearch] = useState('')

  const [from, to] = useMemo(() => range(gran), [gran])

  // Единый массив подразделений для всех RPC
  const scopeUnitIds = useMemo<string[] | null>(() => {
    if (global) return unit ? [unit] : null
    if (accessibleUnitIds.length === 0) return []
    if (unit && accessibleUnitIds.includes(unit)) return [unit]
    return accessibleUnitIds
  }, [global, unit, accessibleUnitIds])

  const byUnitMode = scopeUnitIds === null || scopeUnitIds.length > 1
  const showUnitSelect = global || accessibleUnitIds.length > 1

  useEffect(() => {
    if (global) {
      supabase
        .from('units')
        .select('id, name')
        .eq('is_active', true)
        .order('name')
        .then(({ data }) => setUnits(data ?? []))
    } else if (accessibleUnitIds.length > 1) {
      supabase
        .from('units')
        .select('id, name')
        .in('id', accessibleUnitIds)
        .eq('is_active', true)
        .order('name')
        .then(({ data }) => setUnits(data ?? []))
    } else {
      setUnits([])
    }
  }, [global, accessibleUnitIds])

  useEffect(() => {
    if (scopeUnitIds && scopeUnitIds.length === 0) {
      setSeries([])
      setParts([])
      setLeftByVehicle({})
      setLeftByUnit({})
      setTotalDiesel(0)
      setTotalPetrol(0)
      setActiveVehicles(0)
      setFleet([])
      setVehRows([])
      setFuelSplit({ diesel: { filled: 0, used: 0 }, petrol: { filled: 0, used: 0 } })
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    const pf = format(from, 'yyyy-MM-dd')
    const pt = format(to, 'yyyy-MM-dd')

    Promise.all([
      supabase.rpc('fuel_stats_series', { p_gran: gran, p_from: pf, p_to: pt, p_unit_ids: scopeUnitIds }),
      supabase.rpc('fuel_stats_breakdown', { p_from: pf, p_to: pt, p_unit_ids: scopeUnitIds }),
      supabase.rpc('fuel_stats_vehicles', { p_unit_ids: scopeUnitIds }),
      supabase.rpc('fuel_stats_by_fuel', { p_from: pf, p_to: pt, p_unit_ids: scopeUnitIds }),
    ]).then(([b, c, d, e]) => {
      if (!alive) return
      const err = b.error || c.error || d?.error || e?.error
      if (err) toast.error(err.message)
      setSeries((b.data as Row[]) ?? [])
      setParts((c.data as Part[]) ?? [])

      const rows = (d?.data as VehRow[]) ?? []
      const byV: Record<string, LeftInfo> = {}
      const byU: Record<string, LeftInfo> = {}
      const fl: Record<string, FleetRow> = {}
      let td = 0
      let tp = 0
      let av = 0

      rows.forEach((r) => {
        if (!r.is_active) return
        const left = Number(r.fuel_left || 0)
        const kind = normalizeFuelType(r.fuel_type)
        const f = fl[r.unit_id] ?? (fl[r.unit_id] = { id: r.unit_id, name: r.unit_name, active: 0 })
        f.active++
        av++
        byV[r.vehicle_id] = {
          diesel: kind === 'diesel' ? left : 0,
          petrol: kind === 'petrol' ? left : 0,
        }
        const cur = byU[r.unit_id] ?? EMPTY_INFO
        byU[r.unit_id] = {
          diesel: cur.diesel + (kind === 'diesel' ? left : 0),
          petrol: cur.petrol + (kind === 'petrol' ? left : 0),
        }
        if (kind === 'diesel') td += left
        else tp += left
      })

      setLeftByVehicle(byV)
      setLeftByUnit(byU)
      setVehRows(rows)
      setFleet(Object.values(fl).sort((x, y) => x.name.localeCompare(y.name)))
      setTotalDiesel(td)
      setTotalPetrol(tp)
      setActiveVehicles(av)

      const bf = (e?.data as { kind: string; filled: number; used: number }[]) ?? []
      const pick = (k: string) => {
        const x = bf.find((r) => r.kind === k)
        return { filled: Number(x?.filled ?? 0), used: Number(x?.used ?? 0) }
      }
      setFuelSplit({ diesel: pick('diesel'), petrol: pick('petrol') })
      setLoading(false)
    })

    return () => {
      alive = false
    }
  }, [gran, scopeUnitIds, from, to])

  const maxBar = useMemo(() => {
    const vals = series.flatMap((r) => {
      if (chartFuel === 'diesel') return [Number(r.diesel_used), Number(r.diesel_filled)]
      if (chartFuel === 'petrol') return [Number(r.petrol_used), Number(r.petrol_filled)]
      return [
        Number(r.diesel_used),
        Number(r.diesel_filled),
        Number(r.petrol_used),
        Number(r.petrol_filled),
      ]
    })
    return Math.max(1, ...vals)
  }, [series, chartFuel])

  const scopeName = useMemo(() => {
    if (unit) return units.find((x) => x.id === unit)?.name ?? 'Подразделение'
    if (global) return 'Все подразделения'
    if (accessibleUnitIds.length > 1) return `Мои подразделения (${accessibleUnitIds.length})`
    return profile?.unit?.name ?? 'Моё подразделение'
  }, [unit, units, global, accessibleUnitIds.length, profile?.unit?.name])

  const fleetById = useMemo(() => {
    const m: Record<string, FleetRow> = {}
    for (const f of fleet) m[f.id] = f
    return m
  }, [fleet])

  const infoFor = (p: Part): LeftInfo =>
    byUnitMode ? (leftByUnit[p.id] ?? EMPTY_INFO) : (leftByVehicle[p.id] ?? EMPTY_INFO)

  const sortedParts = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = parts
    if (q) {
      list = list.filter(
        (p) => p.label.toLowerCase().includes(q) || (p.sublabel || '').toLowerCase().includes(q)
      )
    }
    const arr = [...list]
    arr.sort((a, b) => {
      const ia = infoFor(a)
      const ib = infoFor(b)
      let av: number | string = 0
      let bv: number | string = 0
      if (sortKey === 'label') {
        av = a.label
        bv = b.label
      } else if (sortKey === 'diesel_used') {
        av = a.diesel_used
        bv = b.diesel_used
      } else if (sortKey === 'petrol_used') {
        av = a.petrol_used
        bv = b.petrol_used
      } else if (sortKey === 'diesel_filled') {
        av = a.diesel_filled
        bv = b.diesel_filled
      } else if (sortKey === 'petrol_filled') {
        av = a.petrol_filled
        bv = b.petrol_filled
      } else if (sortKey === 'diesel_left') {
        av = ia.diesel
        bv = ib.diesel
      } else {
        av = ia.petrol
        bv = ib.petrol
      }
      const cmp = typeof av === 'string' ? av.localeCompare(String(bv)) : Number(av) - Number(bv)
      return sortDir === 'asc' ? cmp : -cmp
    })
    return arr
  }, [parts, search, sortKey, sortDir, byUnitMode, leftByVehicle, leftByUnit])

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(k)
      setSortDir(k === 'label' ? 'asc' : 'desc')
    }
  }

  const balanceItems = useMemo(() => {
    const items = byUnitMode
      ? fleet.map((f) => ({
          id: f.id,
          label: f.name.replace(' по охране', ''),
          sub: `${f.active} в экспл.`,
          info: leftByUnit[f.id] ?? EMPTY_INFO,
        }))
      : vehRows
          .filter((r) => r.is_active)
          .map((r) => ({
            id: r.vehicle_id,
            label: r.plate,
            sub: r.brand,
            info: leftByVehicle[r.vehicle_id] ?? EMPTY_INFO,
          }))
    return items.sort(
      (a, b) => Math.max(b.info.diesel, b.info.petrol) - Math.max(a.info.diesel, a.info.petrol)
    )
  }, [byUnitMode, fleet, vehRows, leftByUnit, leftByVehicle])

  const aDieselUsed = useCountUp(fuelSplit.diesel.used)
  const aPetrolUsed = useCountUp(fuelSplit.petrol.used)
  const aDieselFilled = useCountUp(fuelSplit.diesel.filled)
  const aPetrolFilled = useCountUp(fuelSplit.petrol.filled)
  const aDieselLeft = useCountUp(totalDiesel)
  const aPetrolLeft = useCountUp(totalPetrol)
  const aActiveVehicles = useCountUp(activeVehicles, 500)

  const periodLabel = TABS.find((t) => t.id === gran)?.label.toLowerCase() ?? ''

  return (
    <div className="space-y-5 animate-fadeIn">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Расход и заправка топлива</h1>
          <p className="text-gray-500 mt-1 flex items-center gap-1.5">
            <Building2 size={16} />
            {scopeName}
          </p>
          {!global && accessibleUnitIds.length > 1 && (
            <p className="text-xs text-gray-400 mt-1">
              Показаны данные ваших подразделений (включая дополнительные доступы).
            </p>
          )}
        </div>
        {showUnitSelect && (
          <select
            className="input sm:max-w-xs"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            aria-label="Подразделение"
          >
            <option value="">{global ? 'Все подразделения' : 'Все мои подразделения'}</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* 4 карточки: Расход, Заправлено, Остаток (только раздельно ДТ/Бензин) и В эксплуатации */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card stat-card !p-4 animate-slideUp" style={{ animationDelay: '0ms' }}>
          <div className="flex items-center justify-between gap-2 text-gray-500 text-sm font-semibold mb-2">
            <span className="flex items-center gap-2">
              <Fuel size={16} /> Расход
            </span>
            <span className="text-xs text-gray-400 flex items-center gap-1 font-normal">
              <TrendingDown size={12} /> за {periodLabel}
            </span>
          </div>
          <FuelPairLarge diesel={aDieselUsed} petrol={aPetrolUsed} />
          <MiniBar
            value={aDieselUsed + aPetrolUsed}
            max={Math.max(aDieselUsed + aPetrolUsed, aDieselFilled + aPetrolFilled, 1)}
            color={USED_COLOR}
          />
        </div>

        <div className="card stat-card !p-4 animate-slideUp" style={{ animationDelay: '100ms' }}>
          <div className="flex items-center justify-between gap-2 text-gray-500 text-sm font-semibold mb-2">
            <span className="flex items-center gap-2">
              <Droplets size={16} /> Заправлено
            </span>
            <span className="text-xs text-gray-400 flex items-center gap-1 font-normal">
              <TrendingUp size={12} /> за {periodLabel}
            </span>
          </div>
          <FuelPairLarge diesel={aDieselFilled} petrol={aPetrolFilled} />
          <MiniBar
            value={aDieselFilled + aPetrolFilled}
            max={Math.max(aDieselUsed + aPetrolUsed, aDieselFilled + aPetrolFilled, 1)}
            color={FILLED_COLOR}
          />
        </div>

        <div className="card stat-card !p-4 animate-slideUp" style={{ animationDelay: '200ms' }}>
          <div className="flex items-center justify-between gap-2 text-gray-500 text-sm font-semibold mb-2">
            <span className="flex items-center gap-2">
              <Gauge size={16} /> Остаток в баках
            </span>
            <span className="text-xs text-gray-400 font-normal">текущий</span>
          </div>
          <FuelPairLarge diesel={aDieselLeft} petrol={aPetrolLeft} />
          <MiniBar
            value={aDieselLeft + aPetrolLeft}
            max={Math.max(aDieselLeft + aPetrolLeft, aDieselFilled + aPetrolFilled, 1)}
            color={DIESEL_COLOR}
          />
        </div>

        <div className="card stat-card !p-4 animate-slideUp" style={{ animationDelay: '300ms' }}>
          <div className="flex items-center gap-2 text-gray-500 text-sm font-semibold mb-2">
            <CheckCircle size={16} /> В эксплуатации
          </div>
          <div className="text-3xl font-extrabold text-gray-800 dark:text-[#faf6f4]">{Math.round(aActiveVehicles)}</div>
          <div className="text-xs text-gray-400 mt-1">активных единиц техники</div>
          <MiniBar value={aActiveVehicles} max={Math.max(activeVehicles, 1)} color="#8a1c2b" />
          <FleetActiveList rows={fleet} />
        </div>
      </div>

      {/* График + Оперативная информация */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 card">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <h2 className="font-extrabold text-lg flex items-center gap-2">
              <TrendingUp size={20} /> Динамика расхода и заправок
            </h2>
            <div className="flex flex-wrap gap-2">
              <div className="grid grid-cols-3 gap-1 bg-stone-100 dark:bg-[#2b2521] rounded-xl p-1">
                {[
                  { id: 'all' as ChartFuel, label: 'Оба' },
                  { id: 'diesel' as ChartFuel, label: 'Дизель' },
                  { id: 'petrol' as ChartFuel, label: 'Бензин' },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setChartFuel(f.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all duration-200 ${
                      chartFuel === f.id
                        ? 'bg-white shadow-soft text-[#8a1c2b] dark:bg-[#3a2a28] dark:text-[#ffb4a8] scale-[1.02]'
                        : 'text-gray-500 hover:text-gray-700 dark:hover:text-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-4 gap-1 bg-stone-100 dark:bg-[#2b2521] rounded-xl p-1">
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setGran(t.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all duration-200 ${
                      gran === t.id
                        ? 'bg-white shadow-soft text-[#8a1c2b] dark:bg-[#3a2a28] dark:text-[#ffb4a8] scale-[1.02]'
                        : 'text-gray-500 hover:text-gray-700 dark:hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-gray-500 mb-2">
            {chartFuel !== 'petrol' && (
              <>
                <span className="flex items-center gap-1">
                  <i className="w-2.5 h-2.5 rounded-sm" style={{ background: DIESEL_COLOR }} /> ДТ расход
                </span>
                <span className="flex items-center gap-1">
                  <i className="w-2.5 h-2.5 rounded-sm" style={{ background: DIESEL_FILL_COLOR }} /> ДТ заправка
                </span>
              </>
            )}
            {chartFuel !== 'diesel' && (
              <>
                <span className="flex items-center gap-1">
                  <i className="w-2.5 h-2.5 rounded-sm" style={{ background: USED_COLOR }} /> Бензин расход
                </span>
                <span className="flex items-center gap-1">
                  <i className="w-2.5 h-2.5 rounded-sm" style={{ background: PETROL_FILL_COLOR }} /> Бензин заправка
                </span>
              </>
            )}
          </div>

          {loading ? (
            <div className="h-64">
              <div className="flex items-end gap-2 h-full pt-6">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="flex-1 min-w-[20px] flex flex-col justify-end gap-2">
                    <Skeleton className="w-full" style={{ height: `${25 + (i % 5) * 12}%` }} />
                    <Skeleton className="h-3 w-8 mx-auto" />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto chart-fade" key={`${gran}-${chartFuel}-${series.length}`}>
              <div className="flex items-end gap-2 h-64 pt-6" style={{ minWidth: series.length * 52 }}>
                {series.map((r, idx) => {
                  const bars = [
                    ...(chartFuel !== 'petrol'
                      ? [
                          { v: Number(r.diesel_used), c: DIESEL_COLOR, name: 'Дизель расход' },
                          { v: Number(r.diesel_filled), c: DIESEL_FILL_COLOR, name: 'Дизель заправка' },
                        ]
                      : []),
                    ...(chartFuel !== 'diesel'
                      ? [
                          { v: Number(r.petrol_used), c: USED_COLOR, name: 'Бензин расход' },
                          { v: Number(r.petrol_filled), c: PETROL_FILL_COLOR, name: 'Бензин заправка' },
                        ]
                      : []),
                  ]
                  const maxIdxVal = Math.max(...bars.map((x) => x.v))
                  return (
                    <div
                      key={r.bucket}
                      className="flex-1 min-w-[44px] h-full flex flex-col justify-end animate-growUp"
                      style={{ animationDelay: `${idx * 25}ms` }}
                    >
                      <div className="flex items-end justify-center gap-0.5 flex-1">
                        {bars.map((b, i) => {
                          const showLabel =
                            b.v > 0 && (gran !== 'day' || (b.v === maxIdxVal && bars.findIndex((x) => x.v === maxIdxVal) === i))
                          return (
                            <div
                              key={i}
                              className="flex-1 max-w-[14px] flex flex-col justify-end h-full items-center group relative"
                            >
                              {showLabel && (
                                <span className="text-[10px] font-bold text-gray-500 mb-0.5">{num(b.v)}</span>
                              )}
                              <div
                                className="w-full rounded-t-md transition-all hover:opacity-80"
                                style={{
                                  height: `${(b.v / maxBar) * 82}%`,
                                  minHeight: b.v > 0 ? 3 : 0,
                                  background: b.c,
                                }}
                              />
                              <div className="absolute bottom-full mb-2 hidden group-hover:block bg-gray-800 text-white text-xs rounded px-2 py-1 whitespace-nowrap z-10">
                                {b.name}: {num(b.v)} л
                              </div>
                            </div>
                          )
                        })}
                      </div>
                      <div className="text-center text-[11px] font-semibold text-gray-500 mt-1.5">
                        {bucketLabel(r.bucket, gran)}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          <div className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-blue-50/70 px-3 py-2.5">
              <div className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">Дизель за период</div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-base font-extrabold">
                <span style={{ color: DIESEL_COLOR }}>Расход: {num(fuelSplit.diesel.used)} л</span>
                <span style={{ color: FILLED_COLOR }}>Заправлено: {num(fuelSplit.diesel.filled)} л</span>
              </div>
            </div>
            <div className="rounded-xl bg-amber-50/70 px-3 py-2.5">
              <div className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">Бензин за период</div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-base font-extrabold">
                <span style={{ color: PETROL_COLOR }}>Расход: {num(fuelSplit.petrol.used)} л</span>
                <span style={{ color: FILLED_COLOR }}>Заправлено: {num(fuelSplit.petrol.filled)} л</span>
              </div>
            </div>
          </div>
        </div>

        <div className="card stat-card flex flex-col animate-slideUp" style={{ animationDelay: '140ms' }}>
          <h2 className="font-extrabold text-lg mb-4 flex items-center gap-2">
            <AlertTriangle size={20} /> Оперативная информация
          </h2>
          <p className="text-xs text-gray-400 -mt-2 mb-3">
            Остаток в баках: {byUnitMode ? 'по подразделениям' : 'по машинам'}
          </p>
          <div className="max-h-[26rem] overflow-y-auto pr-1 flex-1">
            {loading && balanceItems.length === 0 && (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="space-y-2 py-2">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                ))}
              </div>
            )}
            {!loading && balanceItems.length === 0 && <p className="text-gray-400 text-sm">Нет данных</p>}
            {balanceItems.map((b, idx) => (
              <div
                key={b.id}
                className="py-2.5 border-b border-gray-100 last:border-0 animate-slideUp"
                style={{ animationDelay: `${idx * 35}ms` }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate">{b.label}</div>
                    <div className="text-xs text-gray-400 truncate">{b.sub}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <FuelCellLarge diesel={b.info.diesel} petrol={b.info.petrol} />
                    <MiniBar
                      value={b.info.diesel + b.info.petrol}
                      max={Math.max(
                        ...balanceItems.map((x) => x.info.diesel + x.info.petrol),
                        1
                      )}
                      color={b.info.diesel >= b.info.petrol ? DIESEL_COLOR : PETROL_COLOR}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 pt-4 border-t border-gray-100">
            <div className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-2">
              Текущий остаток по видам топлива
            </div>
            <FuelPairLarge diesel={totalDiesel} petrol={totalPetrol} />
          </div>
        </div>
      </div>

      {/* Детальная таблица по подразделениям / машинам */}
      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-extrabold text-lg flex items-center gap-2">
            {byUnitMode ? <Building2 size={20} /> : <Car size={20} />}
            {byUnitMode ? 'По подразделениям' : 'По машинам'}
          </h2>
          {!byUnitMode && (
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                className="input pl-9 sm:max-w-xs"
                placeholder="Поиск..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          )}
        </div>

        {/* Мобильный вид */}
        <div className="md:hidden space-y-3">
          {sortedParts.length === 0 && !loading && <p className="text-gray-400 py-4">Нет данных</p>}
          {sortedParts.map((p, idx) => {
            const info = infoFor(p)
            const activeCount = byUnitMode ? (fleetById[p.id]?.active ?? 0) : 1
            return (
              <div
                key={p.id}
                className="rounded-xl border border-gray-100 p-3 space-y-2.5 animate-slideUp"
                style={{ animationDelay: `${idx * 30}ms` }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-base truncate">{p.label}</div>
                    {p.sublabel && <div className="text-xs text-gray-400 truncate">{p.sublabel}</div>}
                  </div>
                  <span className="shrink-0 text-xs font-bold bg-gray-100 text-gray-700 rounded-lg px-2 py-1">
                    в экспл.: {activeCount}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-gray-100">
                  <div>
                    <div className="text-[11px] font-bold uppercase text-gray-400 mb-1">Расход</div>
                    <FuelCellLarge diesel={p.diesel_used} petrol={p.petrol_used} />
                  </div>
                  <div>
                    <div className="text-[11px] font-bold uppercase text-gray-400 mb-1">Заправка</div>
                    <FuelCellLarge diesel={p.diesel_filled} petrol={p.petrol_filled} />
                  </div>
                  <div>
                    <div className="text-[11px] font-bold uppercase text-gray-400 mb-1">Остаток</div>
                    <FuelCellLarge diesel={info.diesel} petrol={info.petrol} />
                  </div>
                </div>
              </div>
            )
          })}

          {sortedParts.length > 0 && (
            <div className="rounded-xl bg-stone-50 border-2 border-gray-200 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-base text-gray-800">Итого:</span>
                <span className="text-xs font-bold bg-white text-gray-800 rounded-lg px-2 py-1 border">
                  в экспл.: {activeVehicles}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div>
                  <div className="text-[11px] font-bold uppercase text-gray-500 mb-1">Расход</div>
                  <FuelCellLarge diesel={fuelSplit.diesel.used} petrol={fuelSplit.petrol.used} />
                </div>
                <div>
                  <div className="text-[11px] font-bold uppercase text-gray-500 mb-1">Заправка</div>
                  <FuelCellLarge diesel={fuelSplit.diesel.filled} petrol={fuelSplit.petrol.filled} />
                </div>
                <div>
                  <div className="text-[11px] font-bold uppercase text-gray-500 mb-1">Остаток</div>
                  <FuelCellLarge diesel={totalDiesel} petrol={totalPetrol} />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Десктопная таблица */}
        <div className="hidden md:block">
          <div className="grid grid-cols-12 gap-2 items-center mb-2 text-xs font-bold text-gray-400 uppercase tracking-wide px-1 border-b border-gray-100 pb-2">
            <button
              className="col-span-4 flex items-center gap-1 text-left hover:text-gray-700"
              onClick={() => toggleSort('label')}
            >
              {byUnitMode ? 'Подразделение' : 'Машина'} <ArrowUpDown size={12} />
            </button>
            <div className="col-span-2 flex items-center justify-end gap-1.5">
              <span>Расход:</span>
              <button className="inline-flex items-center gap-0.5 hover:text-gray-700" onClick={() => toggleSort('diesel_used')}>
                ДТ{sortKey === 'diesel_used' && <ArrowUpDown size={11} />}
              </button>
              <span>/</span>
              <button className="inline-flex items-center gap-0.5 hover:text-gray-700" onClick={() => toggleSort('petrol_used')}>
                Бенз{sortKey === 'petrol_used' && <ArrowUpDown size={11} />}
              </button>
            </div>
            <div className="col-span-2 flex items-center justify-end gap-1.5">
              <span>Заправка:</span>
              <button className="inline-flex items-center gap-0.5 hover:text-gray-700" onClick={() => toggleSort('diesel_filled')}>
                ДТ{sortKey === 'diesel_filled' && <ArrowUpDown size={11} />}
              </button>
              <span>/</span>
              <button className="inline-flex items-center gap-0.5 hover:text-gray-700" onClick={() => toggleSort('petrol_filled')}>
                Бенз{sortKey === 'petrol_filled' && <ArrowUpDown size={11} />}
              </button>
            </div>
            <div className="col-span-3 flex items-center justify-end gap-1.5">
              <span>Остаток:</span>
              <button className="inline-flex items-center gap-0.5 hover:text-gray-700" onClick={() => toggleSort('diesel_left')}>
                ДТ{sortKey === 'diesel_left' && <ArrowUpDown size={11} />}
              </button>
              <span>/</span>
              <button className="inline-flex items-center gap-0.5 hover:text-gray-700" onClick={() => toggleSort('petrol_left')}>
                Бенз{sortKey === 'petrol_left' && <ArrowUpDown size={11} />}
              </button>
            </div>
            <div className="col-span-1 text-right">В экспл.</div>
          </div>

          <div className="space-y-1">
            {sortedParts.length === 0 && !loading && <p className="text-gray-400 py-4">Нет данных</p>}
            {sortedParts.map((p, idx) => {
              const info = infoFor(p)
              const activeCount = byUnitMode ? (fleetById[p.id]?.active ?? 0) : 1
              return (
                <div
                  key={p.id}
                  className="grid grid-cols-12 gap-2 items-center py-3 border-b border-gray-100 last:border-0 px-1 hover:bg-stone-50 transition animate-slideUp"
                  style={{ animationDelay: `${idx * 30}ms` }}
                >
                  <div className="col-span-4 min-w-0">
                    <span className="font-bold truncate block text-sm">{p.label}</span>
                    {p.sublabel && <span className="text-xs text-gray-400 block truncate">{p.sublabel}</span>}
                  </div>
                  <div className="col-span-2 text-right">
                    <FuelCellLarge diesel={p.diesel_used} petrol={p.petrol_used} />
                  </div>
                  <div className="col-span-2 text-right">
                    <FuelCellLarge diesel={p.diesel_filled} petrol={p.petrol_filled} />
                  </div>
                  <div className="col-span-3 text-right">
                    <FuelCellLarge diesel={info.diesel} petrol={info.petrol} />
                  </div>
                  <div className="col-span-1 text-right text-base font-extrabold text-gray-700">
                    {activeCount}
                  </div>
                </div>
              )
            })}
          </div>

          {sortedParts.length > 0 && (
            <div className="grid grid-cols-12 gap-2 items-center pt-4 mt-2 border-t-2 border-gray-200 px-1">
              <div className="col-span-4 font-extrabold text-base text-gray-800">Итого:</div>
              <div className="col-span-2 text-right">
                <FuelCellLarge diesel={fuelSplit.diesel.used} petrol={fuelSplit.petrol.used} />
              </div>
              <div className="col-span-2 text-right">
                <FuelCellLarge diesel={fuelSplit.diesel.filled} petrol={fuelSplit.petrol.filled} />
              </div>
              <div className="col-span-3 text-right">
                <FuelCellLarge diesel={totalDiesel} petrol={totalPetrol} />
              </div>
              <div className="col-span-1 text-right text-base font-extrabold text-gray-800">
                {activeVehicles}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
