import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { differenceInCalendarDays, format, parseISO, startOfDay, startOfMonth, subDays, subMonths, startOfYear } from 'date-fns'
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
  ArrowUp,
  ArrowDown,
  Building2,
  Car,
  BarChart3,
  CalendarRange,
  Truck,
  X,
  Download,
  Loader2,
} from 'lucide-react'
import toast from 'react-hot-toast'

type Gran = 'day' | 'week' | 'month' | 'quarter' | 'halfyear' | 'year'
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
type FuelAmounts = { filled: number; used: number }
type FuelSplit = { diesel: FuelAmounts; petrol: FuelAmounts }
type FuelRow = { kind: string; filled: number; used: number }
type ChartSegment = { value: number; color: string; name: string }
type ChartBar = { name: string; total: number; segments: ChartSegment[] }
type CapacityStats = { capacity: number; knownLeft: number; withCapacity: number; total: number }

const EMPTY_INFO: LeftInfo = { diesel: 0, petrol: 0 }
const EMPTY_SPLIT: FuelSplit = { diesel: { filled: 0, used: 0 }, petrol: { filled: 0, used: 0 } }
const EMPTY_CAPACITY: CapacityStats = { capacity: 0, knownLeft: 0, withCapacity: 0, total: 0 }

const isCapacityComplete = (s: CapacityStats) => s.total > 0 && s.withCapacity === s.total

const USED_COLOR = '#e5484d'
const FILLED_COLOR = '#1fa38a'
const DIESEL_COLOR = '#3b82f6'
const DIESEL_FILL_COLOR = '#0ea5e9'
const PETROL_COLOR = '#f59e0b'
const PETROL_FILL_COLOR = '#10b981'
const ACTIVE_COLOR = '#10b981'

const num = (v: number) => Number(v).toLocaleString('ru-RU', { maximumFractionDigits: 2 })
const chartLabel = (v: number) => num(Math.round(v * 10) / 10)

const TABS: { id: Gran; label: string }[] = [
  { id: 'day', label: 'Сутки' },
  { id: 'week', label: '7 дней' },
  { id: 'month', label: 'Месяц' },
  { id: 'quarter', label: '3 мес.' },
  { id: 'halfyear', label: '6 мес.' },
  { id: 'year', label: 'Год' },
]

function rpcGran(g: Gran): 'day' | 'week' | 'month' | 'year' {
  if (g === 'week') return 'day'
  if (g === 'quarter' || g === 'halfyear') return 'month'
  return g
}

function range(g: Gran): [Date, Date] {
  const now = new Date()
  if (g === 'day') return [startOfDay(now), now]
  if (g === 'week') return [subDays(now, 6), now]
  if (g === 'month') return [startOfMonth(now), now]
  if (g === 'quarter') return [subMonths(now, 2), now]
  if (g === 'halfyear') return [subMonths(now, 5), now]
  return [startOfYear(now), now]
}

function bucketLabel(b: string, g: Gran) {
  const d = parseISO(b)
  if (g === 'day' || g === 'week') return format(d, 'dd.MM')
  if (g === 'year') return format(d, 'yyyy')
  return format(d, 'LLL', { locale: ru })
}

function normalizeFuelType(ft: string | null): 'diesel' | 'petrol' {
  if (!ft) return 'diesel'
  const u = ft.toUpperCase()
  return u.includes('ДТ') || u.includes('DT') || u.includes('ДИЗ') ? 'diesel' : 'petrol'
}

function parseFuelRows(rows: FuelRow[] | null | undefined): FuelSplit {
  const pick = (kind: 'diesel' | 'petrol'): FuelAmounts => {
    const x = rows?.find((r) => r.kind === kind)
    return { filled: Number(x?.filled ?? 0), used: Number(x?.used ?? 0) }
  }
  return { diesel: pick('diesel'), petrol: pick('petrol') }
}

function fillOf(value: number, capacity: number) {
  if (capacity <= 0) return 0
  return Math.max(0, Math.min(100, (value / capacity) * 100))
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

function MiniBar({
  value,
  max,
  color,
  height = 6,
}: {
  value: number
  max: number
  color: string
  height?: number
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return (
    <div
      className="w-full overflow-hidden rounded-full bg-gray-100 dark:bg-[#332c29]"
      style={{ height }}
      aria-hidden="true"
    >
      <div className="soft-bar h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
    </div>
  )
}

function KpiFuelStat({
  label,
  value,
  color,
  textColor,
}: {
  label: string
  value: number
  color: string
  textColor: string
}) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-2">
      <span className="flex shrink-0 items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-stone-500 dark:text-stone-400">
        <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />
        {label}
      </span>
      <span className="flex min-w-0 items-baseline gap-1 whitespace-nowrap">
        <span className="stats-big-value" style={{ color: textColor }}>
          {num(value)}
        </span>
        <span className="text-[11px] font-bold text-stone-500 dark:text-stone-400">л</span>
      </span>
    </div>
  )
}

function SplitBar({ parts }: { parts: { value: number; color: string; label: string }[] }) {
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0)
  return (
    <div
      className="flex h-2.5 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-[#332c29]"
      role="img"
      aria-label={parts.map((p) => `${p.label}: ${num(p.value)} л`).join(', ')}
    >
      {total > 0 &&
        parts.map((p) => {
          const share = (Math.max(0, p.value) / total) * 100
          if (share <= 0) return null
          return (
            <div
              key={p.label}
              className="h-full first:rounded-l-full last:rounded-r-full"
              style={{ width: `${share}%`, background: p.color }}
              title={`${p.label}: ${num(p.value)} л (${Math.round(share)}%)`}
            />
          )
        })}
    </div>
  )
}

function KpiCard({
  title,
  icon,
  accent,
  badge,
  footer,
  delay = 0,
  children,
}: {
  title: string
  icon: ReactNode
  accent: string
  badge?: string
  footer?: ReactNode
  delay?: number
  children: ReactNode
}) {
  return (
    <div className="card stat-card stats-kpi min-w-0 animate-slideUp" style={{ animationDelay: `${delay}ms` }}>
      <span className="stats-kpi-glow" style={{ background: accent }} aria-hidden="true" />
      <div className="relative z-10">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="stats-icon" style={{ color: accent, background: `${accent}18` }}>
              {icon}
            </span>
            <span className="truncate text-[13px] font-bold text-stone-700 dark:text-stone-200">{title}</span>
          </div>
          {badge && <span className="stats-mini-badge">{badge}</span>}
        </div>
        <div className="mt-3">{children}</div>
        {footer && <div className="mt-3 border-t border-gray-100/80 pt-2.5">{footer}</div>}
      </div>
    </div>
  )
}

function TrendBadge({ delta, goodWhenDown = false }: { delta: number | null; goodWhenDown?: boolean }) {
  if (delta === null) {
    return <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">нет данных за прошлый период</span>
  }
  if (Math.abs(delta) < 0.5) {
    return <span className="text-[11px] font-semibold text-stone-600 dark:text-stone-300">без изменений</span>
  }
  const up = delta > 0
  const good = goodWhenDown ? !up : up
  const Icon = up ? TrendingUp : TrendingDown
  const tone = good
    ? 'bg-emerald-50 text-emerald-700 dark:bg-[#123328] dark:text-[#6ee7b7]'
    : 'bg-red-50 text-red-600 dark:bg-[#3a1515] dark:text-[#fca5a5]'

  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold ${tone}`}
      title="По сравнению с предыдущим периодом такой же длины"
    >
      <Icon size={12} className="shrink-0" />
      {up ? '+' : '−'}{Math.abs(delta).toFixed(1).replace('.0', '')}%
      <span className="truncate font-medium opacity-70">к прошлому</span>
    </span>
  )
}

function FuelCellLarge({ diesel, petrol }: { diesel: number; petrol: number }) {
  return (
    <div className="space-y-0.5 leading-tight tabular-nums">
      <div className="text-base font-extrabold" style={{ color: 'var(--fuel-diesel-text)' }}>
        <span className="mr-1 text-[11px] font-bold opacity-80">ДТ</span>
        {num(diesel)}
      </div>
      <div className="text-base font-extrabold" style={{ color: 'var(--fuel-petrol-text)' }}>
        <span className="mr-1 text-[11px] font-bold opacity-80">Бенз</span>
        {num(petrol)}
      </div>
    </div>
  )
}

function FillCell({
  pct,
  approx = false,
  title,
}: {
  pct: number | null
  approx?: boolean
  title?: string
}) {
  if (pct === null) {
    return (
      <span className="text-xs text-stone-500 dark:text-stone-400" title={title}>
        —
      </span>
    )
  }
  const shown = Math.max(0, Math.min(100, pct))
  return (
    <div className="flex items-center justify-end gap-2" title={title}>
      <div className="h-1.5 w-full max-w-[70px] overflow-hidden rounded-full bg-gray-100 dark:bg-[#332c29]">
        <div
          className="soft-bar h-full rounded-full"
          style={{ width: `${shown}%`, background: shown < 15 ? PETROL_COLOR : FILLED_COLOR }}
        />
      </div>
      <span className="w-9 text-right text-xs font-bold tabular-nums text-stone-700 dark:text-stone-300">
        {approx ? '≈' : ''}
        {Math.round(shown)}%
      </span>
    </div>
  )
}

function Skeleton({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden="true" />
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
  const [fuelSplit, setFuelSplit] = useState<FuelSplit>(EMPTY_SPLIT)
  const [prevTotals, setPrevTotals] = useState({ used: 0, filled: 0 })

  const [sortKey, setSortKey] = useState<SortKey>('diesel_used')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [search, setSearch] = useState('')
  const [exporting, setExporting] = useState<string | null>(null)

  const [from, to] = useMemo(() => range(gran), [gran])
  const [prevFrom, prevTo] = useMemo(() => {
    const days = Math.max(1, differenceInCalendarDays(to, from) + 1)
    const prevToDate = subDays(from, 1)
    return [subDays(prevToDate, days - 1), prevToDate] as [Date, Date]
  }, [from, to])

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
      setFuelSplit(EMPTY_SPLIT)
      setPrevTotals({ used: 0, filled: 0 })
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    const pf = format(from, 'yyyy-MM-dd')
    const pt = format(to, 'yyyy-MM-dd')
    const ppf = format(prevFrom, 'yyyy-MM-dd')
    const ppt = format(prevTo, 'yyyy-MM-dd')

    Promise.all([
      supabase.rpc('fuel_stats_series', { p_gran: rpcGran(gran), p_from: pf, p_to: pt, p_unit_ids: scopeUnitIds }),
      supabase.rpc('fuel_stats_breakdown', { p_from: pf, p_to: pt, p_unit_ids: scopeUnitIds }),
      supabase.rpc('fuel_stats_vehicles', { p_unit_ids: scopeUnitIds }),
      supabase.rpc('fuel_stats_by_fuel', { p_from: pf, p_to: pt, p_unit_ids: scopeUnitIds }),
      supabase.rpc('fuel_stats_by_fuel', { p_from: ppf, p_to: ppt, p_unit_ids: scopeUnitIds }),
    ]).then(([b, c, d, e, prev]) => {
      if (!alive) return
      const err = b.error || c.error || d?.error || e?.error || prev?.error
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

      const currentSplit = parseFuelRows(e?.data as FuelRow[] | null)
      setFuelSplit(currentSplit)
      const previousSplit = parseFuelRows(prev?.data as FuelRow[] | null)
      setPrevTotals({
        used: previousSplit.diesel.used + previousSplit.petrol.used,
        filled: previousSplit.diesel.filled + previousSplit.petrol.filled,
      })
      setLoading(false)
    })

    return () => {
      alive = false
    }
  }, [gran, scopeUnitIds, from, to, prevFrom, prevTo])

  const chartRows = useMemo(() => {
    return series.map((r) => {
      const dUsed = Number(r.diesel_used)
      const pUsed = Number(r.petrol_used)
      const dFilled = Number(r.diesel_filled)
      const pFilled = Number(r.petrol_filled)

      if (chartFuel === 'diesel') {
        return {
          bucket: r.bucket,
          bars: [
            {
              name: 'Дизель расход',
              total: dUsed,
              segments: [{ value: dUsed, color: DIESEL_COLOR, name: 'Дизель расход' }],
            },
            {
              name: 'Дизель заправка',
              total: dFilled,
              segments: [{ value: dFilled, color: DIESEL_FILL_COLOR, name: 'Дизель заправка' }],
            },
          ] satisfies ChartBar[],
        }
      }

      if (chartFuel === 'petrol') {
        return {
          bucket: r.bucket,
          bars: [
            {
              name: 'Бензин расход',
              total: pUsed,
              segments: [{ value: pUsed, color: PETROL_COLOR, name: 'Бензин расход' }],
            },
            {
              name: 'Бензин заправка',
              total: pFilled,
              segments: [{ value: pFilled, color: PETROL_FILL_COLOR, name: 'Бензин заправка' }],
            },
          ] satisfies ChartBar[],
        }
      }

      return {
        bucket: r.bucket,
        bars: [
          {
            name: 'Расход',
            total: dUsed + pUsed,
            segments: [
              { value: dUsed, color: DIESEL_COLOR, name: 'ДТ расход' },
              { value: pUsed, color: PETROL_COLOR, name: 'Бензин расход' },
            ],
          },
          {
            name: 'Заправка',
            total: dFilled + pFilled,
            segments: [
              { value: dFilled, color: DIESEL_FILL_COLOR, name: 'ДТ заправка' },
              { value: pFilled, color: PETROL_FILL_COLOR, name: 'Бензин заправка' },
            ],
          },
        ] satisfies ChartBar[],
      }
    })
  }, [series, chartFuel])

  const maxBar = useMemo(
    () => Math.max(1, ...chartRows.flatMap((row) => row.bars.map((bar) => bar.total))),
    [chartRows]
  )

  const chartTicks = useMemo(
    () =>
      Array.from({ length: 5 }, (_, i) => ({
        top: i * 25,
        value: maxBar - (maxBar / 4) * i,
      })),
    [maxBar]
  )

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

  const partById = useMemo(() => {
    const m: Record<string, Part> = {}
    for (const p of parts) m[p.id] = p
    return m
  }, [parts])

  const capacityStatsByUnit = useMemo(() => {
    const m: Record<string, CapacityStats> = {}
    for (const r of vehRows) {
      if (!r.is_active) continue
      const s = m[r.unit_id] ?? (m[r.unit_id] = { ...EMPTY_CAPACITY })
      s.total += 1
      const cap = Number(r.tank_capacity || 0)
      if (cap > 0) {
        s.capacity += cap
        s.knownLeft += Number(r.fuel_left || 0)
        s.withCapacity += 1
      }
    }
    return m
  }, [vehRows])

  const capacityStatsByVehicle = useMemo(() => {
    const m: Record<string, CapacityStats> = {}
    for (const r of vehRows) {
      if (!r.is_active) continue
      const cap = Number(r.tank_capacity || 0)
      m[r.vehicle_id] = {
        capacity: cap > 0 ? cap : 0,
        knownLeft: cap > 0 ? Number(r.fuel_left || 0) : 0,
        withCapacity: cap > 0 ? 1 : 0,
        total: 1,
      }
    }
    return m
  }, [vehRows])

  const totalCapacityStats = useMemo(() => {
    const total = { ...EMPTY_CAPACITY }
    for (const s of Object.values(capacityStatsByUnit)) {
      total.capacity += s.capacity
      total.knownLeft += s.knownLeft
      total.withCapacity += s.withCapacity
      total.total += s.total
    }
    return total
  }, [capacityStatsByUnit])

  const totalCapacity = totalCapacityStats.capacity
  const capacityComplete = isCapacityComplete(totalCapacityStats)
  const capacityInfoFor = (id: string) =>
    byUnitMode ? (capacityStatsByUnit[id] ?? EMPTY_CAPACITY) : (capacityStatsByVehicle[id] ?? EMPTY_CAPACITY)
  const capacityTitle = (s: CapacityStats) =>
    isCapacityComplete(s)
      ? 'Заполнение баков по остатку топлива'
      : s.capacity > 0
        ? `Заполнение по машинам с указанной ёмкостью бака (${s.withCapacity} из ${s.total} ед.)`
        : 'Ёмкость баков не указана'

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

  const sortIcon = (k: SortKey) => {
    if (sortKey !== k) return <ArrowUpDown size={10} className="opacity-45" />
    return sortDir === 'asc' ? <ArrowUp size={10} /> : <ArrowDown size={10} />
  }

  const balanceItems = useMemo(() => {
    const usedFor = (id: string) => {
      const p = partById[id]
      return {
        diesel: Number(p?.diesel_used || 0),
        petrol: Number(p?.petrol_used || 0),
      }
    }
    const items = byUnitMode
      ? fleet.map((f) => ({
          id: f.id,
          label: f.name.replace(' по охране', ''),
          sub: `${f.active} в экспл.`,
          info: leftByUnit[f.id] ?? EMPTY_INFO,
          used: usedFor(f.id),
          capStats: capacityStatsByUnit[f.id] ?? EMPTY_CAPACITY,
        }))
      : vehRows
          .filter((r) => r.is_active)
          .map((r) => ({
            id: r.vehicle_id,
            label: r.plate,
            sub: r.brand,
            info: leftByVehicle[r.vehicle_id] ?? EMPTY_INFO,
            used: usedFor(r.vehicle_id),
            capStats: capacityStatsByVehicle[r.vehicle_id] ?? EMPTY_CAPACITY,
          }))
    return items.sort(
      (a, b) => Math.max(b.info.diesel, b.info.petrol) - Math.max(a.info.diesel, a.info.petrol)
    )
  }, [byUnitMode, fleet, vehRows, leftByUnit, leftByVehicle, capacityStatsByUnit, capacityStatsByVehicle, partById])

  const aDieselUsed = useCountUp(fuelSplit.diesel.used)
  const aPetrolUsed = useCountUp(fuelSplit.petrol.used)
  const aDieselFilled = useCountUp(fuelSplit.diesel.filled)
  const aPetrolFilled = useCountUp(fuelSplit.petrol.filled)
  const aDieselLeft = useCountUp(totalDiesel)
  const aPetrolLeft = useCountUp(totalPetrol)
  const aActiveVehicles = useCountUp(activeVehicles, 500)

  const totalUsed = fuelSplit.diesel.used + fuelSplit.petrol.used
  const totalFilled = fuelSplit.diesel.filled + fuelSplit.petrol.filled
  const totalLeft = totalDiesel + totalPetrol
  const dieselShare = totalUsed > 0 ? (fuelSplit.diesel.used / totalUsed) * 100 : 0
  const petrolShare = totalUsed > 0 ? 100 - dieselShare : 0
  const coverage = totalUsed > 0 ? (totalFilled / totalUsed) * 100 : null
  const tankPct = totalCapacity > 0 ? Math.min(100, (totalCapacityStats.knownLeft / totalCapacity) * 100) : null
  const activePct = vehRows.length > 0 ? Math.min(100, (activeVehicles / vehRows.length) * 100) : 0
  const usedDelta = prevTotals.used > 0 ? ((totalUsed - prevTotals.used) / prevTotals.used) * 100 : null
  const filledDelta = prevTotals.filled > 0 ? ((totalFilled - prevTotals.filled) / prevTotals.filled) * 100 : null

  const rangeLabel = `${format(from, 'd MMM', { locale: ru })} — ${format(to, 'd MMM yyyy', { locale: ru })}`

  const allExportUnits = useMemo<{ id: string; name: string }[]>(() => {
    if (units.length > 0) {
      if (global) return units
      const allowed = new Set(accessibleUnitIds)
      const list = units.filter((u) => allowed.has(u.id))
      if (list.length > 0) return list
    }
    if (accessibleUnitIds.length > 0) {
      const fallbackName = profile?.unit?.name ?? 'Моё подразделение'
      return accessibleUnitIds.map((id) => ({ id, name: fallbackName }))
    }
    return []
  }, [units, global, accessibleUnitIds, profile?.unit?.name])

  const currentExportUnits = useMemo(
    () => (unit ? allExportUnits.filter((u) => u.id === unit) : allExportUnits),
    [unit, allExportUnits]
  )

  const runExport = async (list: { id: string; name: string }[], key: string) => {
    if (exporting || list.length === 0) return
    setExporting(key)
    try {
      const { exportStatsWorkbook } = await import('@/lib/statsExport')
      await exportStatsWorkbook({ units: list, from, to })
      toast.success(
        list.length === 1 ? 'Отчёт по подразделению скачан' : 'Сводный отчёт скачан'
      )
    } catch (error) {
      console.error(error)
      toast.error('Не удалось сформировать Excel-отчёт')
    } finally {
      setExporting(null)
    }
  }

  return (
    <div className="stats-page space-y-4 sm:space-y-5 animate-fadeIn">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="stats-head-icon shrink-0">
            <BarChart3 size={25} />
          </div>
          <div className="min-w-0">
            <h1 className="page-title">Расход и заправка топлива</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300">
                <Building2 size={14} className="shrink-0" />
                {scopeName}
              </span>
              <span className="stats-chip">
                <CalendarRange size={13} className="shrink-0" />
                {rangeLabel}
              </span>
              {!global && accessibleUnitIds.length > 1 && (
                <span className="text-[11px] text-stone-500 dark:text-stone-400">с учётом дополнительных доступов</span>
              )}
            </div>
          </div>
        </div>
        {showUnitSelect && (
          <div className="relative w-full sm:w-64">
            <Building2
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400"
            />
            <select
              className="input stats-unit-select pl-9 pr-8 text-sm"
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
          </div>
        )}
      </div>

      {/* KPI */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 sm:gap-4">
        <KpiCard
          key={`расход-${gran}-${unit}-${from.toISOString()}`}
          title="Расход"
          icon={<Fuel size={18} />}
          accent={USED_COLOR}
          delay={0}
          footer={<TrendBadge delta={usedDelta} goodWhenDown />}
        >
          <div className="space-y-1.5">
            <KpiFuelStat
              label="ДТ"
              value={aDieselUsed}
              color={DIESEL_COLOR}
              textColor="var(--fuel-diesel-text)"
            />
            <KpiFuelStat
              label="Бензин"
              value={aPetrolUsed}
              color={PETROL_COLOR}
              textColor="var(--fuel-petrol-text)"
            />
          </div>
          <div className="mt-3">
            <SplitBar
              parts={[
                { value: fuelSplit.diesel.used, color: DIESEL_COLOR, label: 'ДТ' },
                { value: fuelSplit.petrol.used, color: PETROL_COLOR, label: 'Бензин' },
              ]}
            />
            <div
              className="mt-2 flex items-center justify-between gap-2 text-[10px] font-semibold text-stone-600 dark:text-stone-300"
              title="Доля топлива в общем расходе за выбранный период"
            >
              <span className="flex items-center gap-1.5">
                <i className="h-2 w-2 rounded-full" style={{ background: DIESEL_COLOR }} aria-hidden="true" />
                ДТ {Math.round(dieselShare)}%
              </span>
              <span className="flex items-center gap-1.5">
                <i className="h-2 w-2 rounded-full" style={{ background: PETROL_COLOR }} aria-hidden="true" />
                Бензин {Math.round(petrolShare)}%
              </span>
            </div>
          </div>
        </KpiCard>

        <KpiCard
          key={`заправлено-${gran}-${unit}-${from.toISOString()}`}
          title="Заправлено"
          icon={<Droplets size={18} />}
          accent={FILLED_COLOR}
          delay={70}
          footer={<TrendBadge delta={filledDelta} />}
        >
          <div className="space-y-1.5">
            <KpiFuelStat
              label="ДТ"
              value={aDieselFilled}
              color={DIESEL_COLOR}
              textColor="var(--fuel-fill-diesel-text)"
            />
            <KpiFuelStat
              label="Бензин"
              value={aPetrolFilled}
              color={PETROL_COLOR}
              textColor="var(--fuel-fill-petrol-text)"
            />
          </div>
          <div className="mt-3">
            <div
              className="flex items-center justify-between gap-2 text-[10px] font-semibold text-stone-600 dark:text-stone-300"
              title="Сколько топлива заправлено относительно израсходованного за период"
            >
              <span>Покрытие расхода</span>
              <span className="tabular-nums">{coverage === null ? '—' : `${Math.round(coverage)}%`}</span>
            </div>
            <div className="mt-1.5">
              <MiniBar
                value={Math.min(totalFilled, totalUsed)}
                max={Math.max(totalUsed, 1)}
                color={FILLED_COLOR}
              />
            </div>
            <div className="mt-1.5 text-[10px] font-medium text-stone-500 dark:text-stone-400">
              Заправлено {num(totalFilled)} л из {num(totalUsed)} л
            </div>
          </div>
        </KpiCard>

        <KpiCard
          key={`остаток-${gran}-${unit}-${from.toISOString()}`}
          title="Остаток в баках"
          icon={<Gauge size={18} />}
          accent={DIESEL_COLOR}
          delay={140}
          footer={
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px] text-stone-600 dark:text-stone-300">
                <span>{capacityComplete ? 'Объём баков' : 'Известный объём баков'}</span>
                <b className="font-bold">{totalCapacity > 0 ? `${num(totalCapacity)} л` : '—'}</b>
              </div>
              {!capacityComplete && (
                <div className="text-[10px] font-medium text-stone-500 dark:text-stone-400">
                  {totalCapacityStats.total === 0
                    ? 'нет данных о технике'
                    : totalCapacityStats.withCapacity === 0
                      ? 'ёмкость баков не указана'
                      : `ёмкость указана у ${totalCapacityStats.withCapacity} из ${totalCapacityStats.total} ед.`}
                </div>
              )}
            </div>
          }
        >
          <div className="space-y-1.5">
            <KpiFuelStat
              label="ДТ"
              value={aDieselLeft}
              color={DIESEL_COLOR}
              textColor="var(--fuel-diesel-text)"
            />
            <KpiFuelStat
              label="Бензин"
              value={aPetrolLeft}
              color={PETROL_COLOR}
              textColor="var(--fuel-petrol-text)"
            />
          </div>
          <div className="mt-3">
            <div
              className="flex items-center justify-between gap-2 text-[10px] font-semibold text-stone-600 dark:text-stone-300"
              title="Остаток топлива относительно объёма баков (по машинам с указанной ёмкостью)"
            >
              <span>{capacityComplete ? 'Заполнено баков' : 'Заполнено известных баков'}</span>
              <span className="tabular-nums">
                {tankPct === null ? '—' : `${capacityComplete ? '' : '≈ '}${Math.round(tankPct)}%`}
              </span>
            </div>
            {tankPct !== null && (
              <div className="mt-1.5">
                <MiniBar
                  value={totalCapacityStats.knownLeft}
                  max={Math.max(totalCapacity, 1)}
                  color={DIESEL_COLOR}
                />
              </div>
            )}
            <div className="mt-1.5 text-[10px] font-medium text-stone-500 dark:text-stone-400">
              {num(totalLeft)} л в баках
              {!capacityComplete && totalCapacity > 0 && (
                <span> · по известной ёмкости {num(totalCapacityStats.knownLeft)} л</span>
              )}
            </div>
          </div>
        </KpiCard>

        <KpiCard
          key={`эксплуатация-${gran}-${unit}-${from.toISOString()}`}
          title="В эксплуатации"
          icon={<CheckCircle size={18} />}
          accent={ACTIVE_COLOR}
          delay={210}
          footer={
            <div className="flex items-center justify-between gap-2 text-[11px] text-stone-600 dark:text-stone-300">
              <span>Подразделений: {fleet.length}</span>
              <b className="font-bold">{vehRows.length > 0 ? `${Math.round(activePct)}% парка` : 'нет данных'}</b>
            </div>
          }
        >
          <div className="flex items-baseline gap-2">
            <span className="stats-big-value text-stone-800 dark:text-stone-100">
              {Math.round(aActiveVehicles)}
            </span>
            <span className="text-sm font-bold text-stone-500 dark:text-stone-400">
              из {vehRows.length} ед.
            </span>
          </div>
          <div className="mt-3">
            <MiniBar value={activeVehicles} max={Math.max(vehRows.length, 1)} color={ACTIVE_COLOR} />
            <div className="mt-1.5 text-[10px] font-medium text-stone-500 dark:text-stone-400">
              {vehRows.length > 0
                ? `${activeVehicles} ед. в работе, ${Math.max(0, vehRows.length - activeVehicles)} не в эксплуатации`
                : 'нет данных о парке'}
            </div>
          </div>
        </KpiCard>
      </div>

      {/* График */}
      <div className="grid grid-cols-1 gap-4 lg:gap-5">
        <div className="card min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="stats-icon" style={{ color: '#0ea5e9', background: '#0ea5e918' }}>
                <BarChart3 size={18} />
              </span>
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold leading-tight">Динамика расхода и заправок</h2>
                <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">Сравнение по выбранному периоду</p>
              </div>
            </div>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end">
              <div className="stats-seg grid grid-cols-3 gap-1">
                {[
                  { id: 'all' as ChartFuel, label: 'Оба' },
                  { id: 'diesel' as ChartFuel, label: 'Дизель' },
                  { id: 'petrol' as ChartFuel, label: 'Бензин' },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setChartFuel(f.id)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all duration-200 ${
                      chartFuel === f.id
                        ? 'bg-white text-[#8a1c2b] shadow-soft dark:bg-[#3a2a28] dark:text-[#ffb4a8]'
                        : 'text-stone-600 hover:text-stone-800 dark:text-stone-300 dark:hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="stats-seg grid w-full grid-cols-3 gap-1 sm:w-auto sm:grid-cols-6">
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setGran(t.id)}
                    className={`rounded-lg px-2 py-1.5 text-xs font-bold transition-all duration-200 sm:text-sm ${
                      gran === t.id
                        ? 'bg-white text-[#8a1c2b] shadow-soft dark:bg-[#3a2a28] dark:text-[#ffb4a8]'
                        : 'text-stone-600 hover:text-stone-800 dark:text-stone-300 dark:hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] font-semibold text-stone-600 dark:text-stone-300">
            {chartFuel !== 'petrol' && (
              <>
                <span className="flex items-center gap-1.5">
                  <i className="h-2.5 w-2.5 rounded-sm" style={{ background: DIESEL_COLOR }} /> ДТ расход
                </span>
                <span className="flex items-center gap-1.5">
                  <i className="h-2.5 w-2.5 rounded-sm" style={{ background: DIESEL_FILL_COLOR }} /> ДТ заправка
                </span>
              </>
            )}
            {chartFuel !== 'diesel' && (
              <>
                <span className="flex items-center gap-1.5">
                  <i className="h-2.5 w-2.5 rounded-sm" style={{ background: PETROL_COLOR }} /> Бензин расход
                </span>
                <span className="flex items-center gap-1.5">
                  <i className="h-2.5 w-2.5 rounded-sm" style={{ background: PETROL_FILL_COLOR }} /> Бензин заправка
                </span>
              </>
            )}
          </div>

          {loading ? (
            <div className="mt-4 h-64">
              <div className="flex h-full items-end gap-2 pt-6">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="flex min-w-[20px] flex-1 flex-col justify-end gap-2">
                    <Skeleton className="w-full" style={{ height: `${25 + (i % 5) * 12}%` }} />
                    <Skeleton className="mx-auto h-3 w-8" />
                  </div>
                ))}
              </div>
            </div>
          ) : series.length === 0 ? (
            <div className="mt-3 grid h-64 place-items-center text-center">
              <div>
                <BarChart3 className="mx-auto mb-2 text-stone-400 dark:text-stone-500" size={28} />
                <p className="text-sm text-stone-500 dark:text-stone-400">Нет данных за выбранный период</p>
              </div>
            </div>
          ) : (
            <div className="chart-fade mt-4" key={`${gran}-${chartFuel}-${series.length}`}>
              <div className="flex min-w-0 gap-2">
                <div className="flex h-64 w-9 shrink-0 flex-col justify-between pb-0 pt-8 text-right text-[10px] font-semibold tabular-nums text-stone-500 dark:text-stone-400">
                  {chartTicks.map((t) => (
                    <span key={t.top} className="leading-none">
                      {num(Math.round(t.value))}
                    </span>
                  ))}
                </div>
                <div className="stats-scroll min-w-0 flex-1 overflow-x-auto pb-1">
                  <div style={{ minWidth: Math.max(series.length * 62, 300) }}>
                    <div className="relative h-64 pt-8">
                      <div className="absolute inset-x-0 bottom-0 top-8">
                        {chartTicks.map((t) => (
                          <div
                            key={t.top}
                            className="absolute inset-x-0 border-t border-dashed border-gray-100 dark:border-[#332c29]"
                            style={{ top: `${t.top}%` }}
                          />
                        ))}
                        <div className="absolute inset-0 flex items-end gap-1">
                          {chartRows.map((row, idx) => (
                            <div
                              key={row.bucket}
                              className="flex h-full min-w-[58px] flex-1 items-end justify-center gap-1.5 animate-growUp"
                              style={{ animationDelay: `${idx * 25}ms` }}
                            >
                              {row.bars.map((bar) => {
                                return (
                                <div
                                  key={bar.name}
                                  className="group relative flex h-full max-w-[26px] flex-1 flex-col items-center justify-end"
                                  title={`${bar.name}: ${num(bar.total)} л`}
                                >
                                  {bar.total > 0 && (
                                    <>
                                      <span
                                        className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded bg-white/85 px-0.5 text-[9px] font-bold leading-[1.3] tabular-nums text-stone-700 dark:bg-[#1d1917]/85 dark:text-stone-100"
                                        style={{ bottom: `calc(${(bar.total / maxBar) * 100}% + 4px)` }}
                                      >
                                        {chartLabel(bar.total)}
                                      </span>
                                      <div
                                        className="flex w-full flex-col-reverse overflow-hidden rounded-t-[5px] transition-all duration-200 hover:brightness-110"
                                        style={{
                                          height: `${(bar.total / maxBar) * 100}%`,
                                          minHeight: 3,
                                          boxShadow: 'inset 0 1px 0 rgba(255,255,255,.25)',
                                        }}
                                      >
                                        {bar.segments.map((seg) => {
                                          if (seg.value <= 0) return null
                                          return (
                                            <div
                                              key={seg.name}
                                              style={{
                                                height: `${(seg.value / bar.total) * 100}%`,
                                                background: seg.color,
                                              }}
                                            />
                                          )
                                        })}
                                      </div>
                                    </>
                                  )}
                                  <div
                                    className="pointer-events-none absolute left-1/2 z-30 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-gray-900 px-2.5 py-1.5 text-[10px] font-semibold text-white shadow-lg group-hover:block dark:bg-black"
                                    style={{ bottom: `calc(${(bar.total / maxBar) * 100}% + 16px)` }}
                                  >
                                    <div className="mb-0.5 font-bold">
                                      {bar.name}: {num(bar.total)} л
                                    </div>
                                    {bar.segments
                                      .filter((seg) => seg.value > 0)
                                      .map((seg) => (
                                        <div key={seg.name} className="flex items-center gap-1.5">
                                          <i
                                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                                            style={{ background: seg.color }}
                                          />
                                          {seg.name}: {num(seg.value)} л
                                        </div>
                                      ))}
                                  </div>
                                </div>
                                )
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="flex gap-1 pl-0">
                      {series.map((r) => (
                        <div
                          key={r.bucket}
                          className="min-w-[58px] flex-1 pt-1.5 text-center text-[11px] font-semibold text-stone-600 dark:text-stone-300"
                        >
                          {bucketLabel(r.bucket, gran)}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-gray-100 pt-4 sm:grid-cols-2">
            <div className="stats-period-card stats-period-card--diesel">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wide text-stone-600 dark:text-stone-300">Дизель за период</span>
                <Fuel size={14} style={{ color: DIESEL_COLOR }} />
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <div>
                  <div className="text-[10px] font-medium text-stone-500 dark:text-stone-400">Расход</div>
                  <div className="text-base font-extrabold tabular-nums" style={{ color: 'var(--fuel-diesel-text)' }}>
                    {num(fuelSplit.diesel.used)} л
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium text-stone-500 dark:text-stone-400">Заправлено</div>
                  <div className="text-base font-extrabold tabular-nums" style={{ color: 'var(--fuel-fill-diesel-text)' }}>
                    {num(fuelSplit.diesel.filled)} л
                  </div>
                </div>
              </div>
            </div>
            <div className="stats-period-card stats-period-card--petrol">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wide text-stone-600 dark:text-stone-300">Бензин за период</span>
                <Droplets size={14} style={{ color: PETROL_COLOR }} />
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <div>
                  <div className="text-[10px] font-medium text-stone-500 dark:text-stone-400">Расход</div>
                  <div className="text-base font-extrabold tabular-nums" style={{ color: 'var(--fuel-petrol-text)' }}>
                    {num(fuelSplit.petrol.used)} л
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium text-stone-500 dark:text-stone-400">Заправлено</div>
                  <div className="text-base font-extrabold tabular-nums" style={{ color: 'var(--fuel-fill-petrol-text)' }}>
                    {num(fuelSplit.petrol.filled)} л
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Оперативная информация — НОВЫЙ БЛОК */}
        <div className="card stat-card flex min-w-0 flex-col animate-slideUp" style={{ animationDelay: '100ms' }}>
          <div className="flex items-center gap-2.5">
            <span className="stats-icon" style={{ color: PETROL_COLOR, background: `${PETROL_COLOR}18` }}>
              <AlertTriangle size={18} />
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold leading-tight">Оперативная информация</h2>
              <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                Расход и остатки по {byUnitMode ? 'подразделениям' : 'машинам'} · {balanceItems.length}
              </p>
            </div>
          </div>

          <div className="stats-scroll mt-3 max-h-[30rem] overflow-y-auto pr-1">
            {loading && balanceItems.length === 0 && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="space-y-2 rounded-xl border border-gray-100 p-3 dark:border-[#332c29]">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                ))}
              </div>
            )}
            {!loading && balanceItems.length === 0 && <p className="py-4 text-sm text-stone-500 dark:text-stone-400">Нет данных</p>}
            {balanceItems.length > 0 && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {balanceItems.map((b, idx) => {
              const capStats = b.capStats
              const capComplete = isCapacityComplete(capStats)
              const pct = capStats.capacity > 0 ? fillOf(capStats.knownLeft, capStats.capacity) : null
              const low = pct !== null && pct < 15
              return (
                <div
                  key={b.id}
                  className="stats-op-row items-start rounded-xl border border-gray-100 bg-stone-50/50 dark:border-[#332c29] dark:bg-[#241f1c]/60 animate-slideUp"
                  style={{ animationDelay: `${idx * 30}ms` }}
                >
                  <span
                    className="stats-icon-sm mt-0.5 shrink-0"
                    style={{ color: USED_COLOR, background: `${USED_COLOR}18` }}
                  >
                    <Fuel size={15} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold">{b.label}</span>
                      {low && (
                        <AlertTriangle
                          size={12}
                          className="shrink-0 text-amber-500"
                          aria-label="Низкий остаток"
                        />
                      )}
                    </div>
                    <div className="truncate text-[11px] text-stone-500 dark:text-stone-400">{b.sub}</div>
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                      <div>
                        <div className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                          <i className="h-1.5 w-1.5 rounded-full" style={{ background: DIESEL_COLOR }} />
                          ДТ
                        </div>
                        <div className="text-base font-extrabold leading-tight tabular-nums" style={{ color: 'var(--fuel-diesel-text)' }}>
                          {num(b.used.diesel)}
                          <span className="ml-0.5 text-[10px] font-semibold text-stone-500 dark:text-stone-400">л</span>
                        </div>
                        <div className="text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                          ост. {num(b.info.diesel)}
                        </div>
                      </div>
                      <div>
                        <div className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                          <i className="h-1.5 w-1.5 rounded-full" style={{ background: PETROL_COLOR }} />
                          Бензин
                        </div>
                        <div className="text-base font-extrabold leading-tight tabular-nums" style={{ color: 'var(--fuel-petrol-text)' }}>
                          {num(b.used.petrol)}
                          <span className="ml-0.5 text-[10px] font-semibold text-stone-500 dark:text-stone-400">л</span>
                        </div>
                        <div className="text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                          ост. {num(b.info.petrol)}
                        </div>
                      </div>
                    </div>
                    {pct !== null && (
                      <div className="mt-1.5 flex items-center gap-2" title={capacityTitle(capStats)}>
                        <MiniBar
                          value={capStats.knownLeft}
                          max={Math.max(capStats.capacity, 1)}
                          color={pct < 15 ? PETROL_COLOR : FILLED_COLOR}
                        />
                        <span className="w-10 shrink-0 text-right text-[10px] font-bold tabular-nums text-stone-600 dark:text-stone-300">
                          {capComplete ? '' : '≈ '}
                          {Math.round(pct)}%
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
            </div>
            )}
          </div>

          <div className="mt-3 rounded-xl border border-gray-100 bg-stone-50/80 p-3 dark:border-[#332c29] dark:bg-[#241f1c]">
            <div className="text-[10px] font-bold uppercase tracking-wide text-stone-600 dark:text-stone-300">
              Расход за период
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-gray-100 bg-white/80 p-2.5 dark:border-[#3a322d] dark:bg-[#2a2421]">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-stone-600 dark:text-stone-300">
                  <i className="h-1.5 w-1.5 rounded-full" style={{ background: DIESEL_COLOR }} />
                  ДТ
                </div>
                <div className="mt-0.5 text-xl font-extrabold leading-tight tabular-nums" style={{ color: 'var(--fuel-diesel-text)' }}>
                  {num(aDieselUsed)}
                  <span className="ml-0.5 text-[10px] font-semibold text-stone-500 dark:text-stone-400">л</span>
                </div>
                <div className="mt-0.5 text-[9px] font-semibold text-stone-500 dark:text-stone-400">
                  остаток {num(aDieselLeft)} л
                </div>
              </div>
              <div className="rounded-lg border border-gray-100 bg-white/80 p-2.5 dark:border-[#3a322d] dark:bg-[#2a2421]">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-stone-600 dark:text-stone-300">
                  <i className="h-1.5 w-1.5 rounded-full" style={{ background: PETROL_COLOR }} />
                  Бензин
                </div>
                <div className="mt-0.5 text-xl font-extrabold leading-tight tabular-nums" style={{ color: 'var(--fuel-petrol-text)' }}>
                  {num(aPetrolUsed)}
                  <span className="ml-0.5 text-[10px] font-semibold text-stone-500 dark:text-stone-400">л</span>
                </div>
                <div className="mt-0.5 text-[9px] font-semibold text-stone-500 dark:text-stone-400">
                  остаток {num(aPetrolLeft)} л
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Детальная таблица */}
      <div className="card min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="stats-icon" style={{ color: USED_COLOR, background: `${USED_COLOR}18` }}>
              {byUnitMode ? <Truck size={18} /> : <Car size={18} />}
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold leading-tight">
                {byUnitMode ? 'Подразделения' : 'Машины'}
              </h2>
              <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                {search ? `Найдено: ${sortedParts.length}` : `Записей: ${sortedParts.length}`}
              </p>
            </div>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
            {currentExportUnits.length === 1 && allExportUnits.length > 1 ? (
              <>
                <button
                  type="button"
                  className="stats-export-btn"
                  onClick={() => runExport(currentExportUnits, 'current')}
                  disabled={Boolean(exporting)}
                  title="Скачать отчёт по выбранному подразделению"
                >
                  {exporting === 'current' ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Download size={15} />
                  )}
                  Это подразделение
                </button>
                <button
                  type="button"
                  className="stats-export-btn"
                  onClick={() => runExport(allExportUnits, 'all')}
                  disabled={Boolean(exporting)}
                  title="Скачать отчёт по всем подразделениям"
                >
                  {exporting === 'all' ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Download size={15} />
                  )}
                  Все подразделения
                </button>
              </>
            ) : (
              <button
                type="button"
                className="stats-export-btn"
                onClick={() => runExport(currentExportUnits, 'all')}
                disabled={Boolean(exporting) || currentExportUnits.length === 0}
                title="Скачать подробный отчёт в Excel"
              >
                {exporting === 'all' ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Download size={15} />
                )}
                Скачать Excel
              </button>
            )}
            <div className="relative w-full sm:w-64">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400" />
              <input
                className="input pl-9 pr-9 text-sm"
                placeholder={byUnitMode ? 'Поиск подразделения...' : 'Поиск машины...'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Поиск"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-stone-500 dark:text-stone-400 transition hover:bg-gray-100 hover:text-stone-700 dark:text-stone-300 dark:hover:bg-[#332c29]"
                  aria-label="Сбросить поиск"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        </div>

        {loading && sortedParts.length === 0 ? (
          <div className="mt-4 space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 rounded-xl px-2 py-3">
                <Skeleton className="h-4 w-1/4" />
                <Skeleton className="ml-auto h-4 w-16" />
                <Skeleton className="h-4 w-16" />
                <Skeleton className="hidden h-4 w-16 sm:block" />
                <Skeleton className="hidden h-1.5 w-20 sm:block" />
              </div>
            ))}
          </div>
        ) : sortedParts.length === 0 ? (
          <div className="py-10 text-center">
            <Search className="mx-auto mb-2 text-stone-400 dark:text-stone-500" size={24} />
            <p className="text-sm text-stone-500 dark:text-stone-400">{search ? 'Ничего не найдено' : 'Нет данных за период'}</p>
            {search && (
              <button
                className="mt-2 text-xs font-bold text-[#8a1c2b] hover:underline dark:text-[#ffa294]"
                onClick={() => setSearch('')}
              >
                Сбросить поиск
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Мобильный вид */}
            <div className="mt-4 space-y-3 md:hidden">
              {sortedParts.map((p, idx) => {
                const info = infoFor(p)
                const activeCount = byUnitMode ? (fleetById[p.id]?.active ?? 0) : 1
                const capInfo = capacityInfoFor(p.id)
                const capComplete = isCapacityComplete(capInfo)
                const pct = capInfo.capacity > 0 ? fillOf(capInfo.knownLeft, capInfo.capacity) : null
                return (
                  <div
                    key={p.id}
                    className="rounded-xl border border-gray-100 p-3 space-y-2.5 animate-slideUp"
                    style={{ animationDelay: `${idx * 30}ms` }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-base font-bold">{p.label}</div>
                        {p.sublabel && <div className="truncate text-xs text-stone-500 dark:text-stone-400">{p.sublabel}</div>}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {byUnitMode && (
                          <button
                            type="button"
                            className="stats-row-export"
                            onClick={() =>
                              runExport(
                                [{ id: p.id, name: fleetById[p.id]?.name ?? p.label }],
                                `row-${p.id}`
                              )
                            }
                            disabled={Boolean(exporting)}
                            title="Скачать отчёт по подразделению"
                            aria-label={`Скачать отчёт: ${p.label}`}
                          >
                            {exporting === `row-${p.id}` ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Download size={13} />
                            )}
                          </button>
                        )}
                        <span className="stats-mini-badge">в экспл.: {activeCount}</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 border-t border-gray-100 pt-1">
                      <div>
                        <div className="mb-1 text-[11px] font-bold uppercase text-stone-500 dark:text-stone-400">Расход</div>
                        <FuelCellLarge diesel={p.diesel_used} petrol={p.petrol_used} />
                      </div>
                      <div>
                        <div className="mb-1 text-[11px] font-bold uppercase text-stone-500 dark:text-stone-400">Заправка</div>
                        <FuelCellLarge diesel={p.diesel_filled} petrol={p.petrol_filled} />
                      </div>
                      <div>
                        <div className="mb-1 text-[11px] font-bold uppercase text-stone-500 dark:text-stone-400">Остаток</div>
                        <FuelCellLarge diesel={info.diesel} petrol={info.petrol} />
                      </div>
                    </div>
                    {pct !== null && (
                      <div className="border-t border-gray-100 pt-2" title={capacityTitle(capInfo)}>
                        <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-semibold text-stone-500 dark:text-stone-400">
                          <span>{capComplete ? 'Заполнение баков' : 'Заполнение известных баков'}</span>
                          <span>
                            {capComplete ? '' : '≈ '}
                            {Math.round(pct)}%
                          </span>
                        </div>
                        <MiniBar
                          value={capInfo.knownLeft}
                          max={Math.max(capInfo.capacity, 1)}
                          color={pct < 15 ? PETROL_COLOR : FILLED_COLOR}
                        />
                      </div>
                    )}
                  </div>
                )
              })}

              <div className="space-y-2 rounded-xl border-2 border-gray-200 bg-stone-50 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-base font-extrabold text-stone-800 dark:text-stone-100">Итого:</span>
                  <span className="stats-mini-badge">в экспл.: {activeVehicles}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div>
                    <div className="mb-1 text-[11px] font-bold uppercase text-stone-600 dark:text-stone-300">Расход</div>
                    <FuelCellLarge diesel={fuelSplit.diesel.used} petrol={fuelSplit.petrol.used} />
                  </div>
                  <div>
                    <div className="mb-1 text-[11px] font-bold uppercase text-stone-600 dark:text-stone-300">Заправка</div>
                    <FuelCellLarge diesel={fuelSplit.diesel.filled} petrol={fuelSplit.petrol.filled} />
                  </div>
                  <div>
                    <div className="mb-1 text-[11px] font-bold uppercase text-stone-600 dark:text-stone-300">Остаток</div>
                    <FuelCellLarge diesel={totalDiesel} petrol={totalPetrol} />
                  </div>
                </div>
              </div>
            </div>

            {/* Десктопная таблица */}
            <div className="mt-4 hidden md:block">
              <div className="grid grid-cols-12 items-center gap-2 border-b border-gray-100 px-2 pb-2 text-[10px] font-bold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                <button className="col-span-3 flex items-center gap-1 text-left hover:text-stone-700 dark:text-stone-200" onClick={() => toggleSort('label')}>
                  {byUnitMode ? 'Подразделение' : 'Машина'} {sortIcon('label')}
                </button>
                <div className="col-span-2 text-right">
                  <span className="block text-[10px] font-bold uppercase tracking-wide text-stone-500 dark:text-stone-400">Расход, л</span>
                  <span className="flex justify-end gap-1">
                    <button className="stats-sort" onClick={() => toggleSort('diesel_used')}>ДТ {sortIcon('diesel_used')}</button>
                    <button className="stats-sort" onClick={() => toggleSort('petrol_used')}>Бенз {sortIcon('petrol_used')}</button>
                  </span>
                </div>
                <div className="col-span-2 text-right">
                  <span className="block text-[10px] font-bold uppercase tracking-wide text-stone-500 dark:text-stone-400">Заправка, л</span>
                  <span className="flex justify-end gap-1">
                    <button className="stats-sort" onClick={() => toggleSort('diesel_filled')}>ДТ {sortIcon('diesel_filled')}</button>
                    <button className="stats-sort" onClick={() => toggleSort('petrol_filled')}>Бенз {sortIcon('petrol_filled')}</button>
                  </span>
                </div>
                <div className="col-span-2 text-right">
                  <span className="block text-[10px] font-bold uppercase tracking-wide text-stone-500 dark:text-stone-400">Остаток, л</span>
                  <span className="flex justify-end gap-1">
                    <button className="stats-sort" onClick={() => toggleSort('diesel_left')}>ДТ {sortIcon('diesel_left')}</button>
                    <button className="stats-sort" onClick={() => toggleSort('petrol_left')}>Бенз {sortIcon('petrol_left')}</button>
                  </span>
                </div>
                <div
                  className="col-span-2 text-right"
                  title="Заполнение по машинам с указанной ёмкостью бака; ≈ — ёмкость указана не для всей техники"
                >
                  Баки
                </div>
                <div className="col-span-1 text-right">Ед.</div>
              </div>

              <div className="mt-1">
                {sortedParts.map((p, idx) => {
                  const info = infoFor(p)
                  const activeCount = byUnitMode ? (fleetById[p.id]?.active ?? 0) : 1
                  const capInfo = capacityInfoFor(p.id)
                  const capComplete = isCapacityComplete(capInfo)
                  const pct = capInfo.capacity > 0 ? fillOf(capInfo.knownLeft, capInfo.capacity) : null
                  return (
                    <div
                      key={p.id}
                      className="stats-table-row grid grid-cols-12 items-center gap-2 px-2 py-2.5 animate-slideUp"
                      style={{ animationDelay: `${idx * 25}ms` }}
                    >
                      <div className="col-span-3 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="block min-w-0 truncate text-sm font-bold">{p.label}</span>
                          {byUnitMode && (
                            <button
                              type="button"
                              className="stats-row-export"
                              onClick={() =>
                                runExport(
                                  [{ id: p.id, name: fleetById[p.id]?.name ?? p.label }],
                                  `row-${p.id}`
                                )
                              }
                              disabled={Boolean(exporting)}
                              title="Скачать отчёт по подразделению"
                              aria-label={`Скачать отчёт: ${p.label}`}
                            >
                              {exporting === `row-${p.id}` ? (
                                <Loader2 size={13} className="animate-spin" />
                              ) : (
                                <Download size={13} />
                              )}
                            </button>
                          )}
                        </div>
                        {p.sublabel && <span className="block truncate text-xs text-stone-500 dark:text-stone-400">{p.sublabel}</span>}
                      </div>
                      <div className="col-span-2 text-right">
                        <FuelCellLarge diesel={p.diesel_used} petrol={p.petrol_used} />
                      </div>
                      <div className="col-span-2 text-right">
                        <FuelCellLarge diesel={p.diesel_filled} petrol={p.petrol_filled} />
                      </div>
                      <div className="col-span-2 text-right">
                        <FuelCellLarge diesel={info.diesel} petrol={info.petrol} />
                      </div>
                      <div className="col-span-2">
                        <FillCell
                          pct={pct}
                          approx={pct !== null && !capComplete}
                          title={capacityTitle(capInfo)}
                        />
                      </div>
                      <div className="col-span-1 text-right text-sm font-extrabold text-stone-700 dark:text-stone-200">
                        {activeCount}
                      </div>
                    </div>
                  )
                })}
              </div>

              <div className="mt-2 grid grid-cols-12 items-center gap-2 rounded-xl bg-stone-50 px-2 py-3 dark:bg-[#241f1c]">
                <div className="col-span-3 text-base font-extrabold text-stone-800 dark:text-stone-100">Итого:</div>
                <div className="col-span-2 text-right">
                  <FuelCellLarge diesel={fuelSplit.diesel.used} petrol={fuelSplit.petrol.used} />
                </div>
                <div className="col-span-2 text-right">
                  <FuelCellLarge diesel={fuelSplit.diesel.filled} petrol={fuelSplit.petrol.filled} />
                </div>
                <div className="col-span-2 text-right">
                  <FuelCellLarge diesel={totalDiesel} petrol={totalPetrol} />
                </div>
                <div className="col-span-2">
                  <FillCell
                    pct={tankPct}
                    approx={tankPct !== null && !capacityComplete}
                    title={capacityTitle(totalCapacityStats)}
                  />
                </div>
                <div className="col-span-1 text-right text-base font-extrabold text-stone-800 dark:text-stone-100">
                  {activeVehicles}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
