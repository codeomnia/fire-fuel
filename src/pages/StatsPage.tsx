import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { differenceInCalendarDays, endOfMonth, format, parseISO, startOfDay, startOfMonth, subDays, subMonths, startOfYear } from 'date-fns'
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
  BarChart3,
  CalendarRange,
  CalendarClock,
  Clock3,
  FileWarning,
  EyeOff,
  ChevronRight,
  Truck,
  Download,
  Loader2,
} from 'lucide-react'
import toast from 'react-hot-toast'
import FireTruckIcon from '@/components/icons/FireTruckIcon'
import SearchCombobox, { type ComboOption } from '@/components/SearchCombobox'
import { roundFuel } from '@/lib/vehicleCard'

type Gran = 'day' | 'week' | 'month' | 'quarter' | 'halfyear' | 'year'
type ChartFuel = 'all' | 'diesel' | 'petrol'
type ChartMetric = 'used' | 'filled' | 'left'
type OpFilter = 'all' | 'negative' | 'low' | 'idle'
type BalanceRow = { bucket: string; diesel_left: number; petrol_left: number }
type AttentionVehicle = {
  vehicle_id: string
  unit_id: string
  unit_name: string
  plate: string
  brand: string
  fuel_type: string | null
  tank_capacity: number | null
  is_active: boolean
  fuel_left: number
  trips_count: number
  diesel_used: number
  petrol_used: number
}
type AttentionUnit = { id: string; name: string; trips_count: number }
type AttentionPayload = {
  vehicles: AttentionVehicle[]
  no_order_trips: number
  unclosed_month: string
  unclosed_units: AttentionUnit[]
}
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
const LOW_LEFT_PCT = 15

const isLowLeft = (left: number, capacity: number) =>
  capacity > 0 && left >= 0 && (left / capacity) * 100 < LOW_LEFT_PCT

const isCapacityComplete = (s: CapacityStats) => s.total > 0 && s.withCapacity === s.total

const USED_COLOR = '#e5484d'
const FILLED_COLOR = '#1fa38a'
const DIESEL_COLOR = '#3b82f6'
const DIESEL_FILL_COLOR = '#0ea5e9'
const PETROL_COLOR = '#f59e0b'
const PETROL_FILL_COLOR = '#10b981'
const ACTIVE_COLOR = '#10b981'

const CHART_METRIC_META: Record<
  ChartMetric,
  {
    label: string
    short: string
    barName: string
    dieselName: string
    petrolName: string
    dieselColor: string
    petrolColor: string
    hint: string
  }
> = {
  used: {
    label: 'Расход',
    short: 'Расход',
    barName: 'Расход',
    dieselName: 'ДТ расход',
    petrolName: 'Бензин расход',
    dieselColor: DIESEL_COLOR,
    petrolColor: PETROL_COLOR,
    hint: 'Израсходовано топлива по выездам за выбранный период',
  },
  filled: {
    label: 'Заправлено',
    short: 'Заправлено',
    barName: 'Заправлено',
    dieselName: 'ДТ заправка',
    petrolName: 'Бензин заправка',
    dieselColor: DIESEL_FILL_COLOR,
    petrolColor: PETROL_FILL_COLOR,
    hint: 'Заправлено топлива по выездам за выбранный период',
  },
  left: {
    label: 'Остаток на конец дня',
    short: 'Остаток',
    barName: 'Остаток на конец дня',
    dieselName: 'ДТ остаток',
    petrolName: 'Бензин остаток',
    dieselColor: DIESEL_COLOR,
    petrolColor: PETROL_COLOR,
    hint: 'Остаток топлива в баках на конец дня (по последнему выезду на дату)',
  },
}

const num = (v: number) => roundFuel(Number(v), 2).toLocaleString('ru-RU', { maximumFractionDigits: 2 })
const chartLabel = (v: number) => num(Math.round(v * 10) / 10)
const shortList = (items: string[], max = 3) => {
  if (items.length === 0) return ''
  if (items.length <= max) return items.join(', ')
  return `${items.slice(0, max).join(', ')} +${items.length - max}`
}

const TABS: { id: Gran; label: string }[] = [
  { id: 'day', label: 'Сутки' },
  { id: 'week', label: '7 дней' },
  { id: 'month', label: 'Месяц' },
  { id: 'quarter', label: '3 мес.' },
  { id: 'halfyear', label: '6 мес.' },
  { id: 'year', label: 'Год' },
]

function rpcGran(g: Gran): 'day' | 'week' | 'month' | 'year' {
  if (g === 'week' || g === 'month') return 'day'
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

function chartRange(g: Gran): [Date, Date] {
  const now = new Date()
  if (g === 'month') return [startOfMonth(now), endOfMonth(now)]
  return range(g)
}

function bucketLabel(b: string, g: Gran) {
  const d = parseISO(b)
  if (g === 'day' || g === 'week' || g === 'month') return format(d, 'dd.MM')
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
    <div className="flex min-w-0 items-baseline justify-between gap-1.5">
      <span className="flex shrink-0 items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-stone-500 dark:text-stone-400 sm:text-[10px]">
        <i className="h-1.5 w-1.5 shrink-0 rounded-full sm:h-2 sm:w-2" style={{ background: color }} aria-hidden="true" />
        {label}
      </span>
      <span className="flex min-w-0 items-baseline gap-0.5 whitespace-nowrap sm:gap-1">
        <span className="stats-big-value" style={{ color: textColor }}>
          {num(value)}
        </span>
        <span className="text-[10px] font-bold text-stone-500 dark:text-stone-400">л</span>
      </span>
    </div>
  )
}

function SplitBar({ parts }: { parts: { value: number; color: string; label: string }[] }) {
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0)
  return (
    <div
      className="flex h-2 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-[#332c29]"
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
  mobileTitle,
  icon,
  accent,
  badge,
  footer,
  delay = 0,
  children,
}: {
  title: string
  mobileTitle?: string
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
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="stats-kpi-icon" style={{ color: accent, background: `${accent}18` }}>
              {icon}
            </span>
            <span
              className="truncate text-[11px] font-bold leading-tight text-stone-700 dark:text-stone-200 sm:text-[13px]"
              title={title}
            >
              <span className="sm:hidden">{mobileTitle ?? title}</span>
              <span className="hidden sm:inline">{title}</span>
            </span>
          </div>
          {badge && <span className="stats-mini-badge">{badge}</span>}
        </div>
        <div className="mt-2">{children}</div>
        {footer && <div className="mt-2 border-t border-gray-100/80 pt-2">{footer}</div>}
      </div>
    </div>
  )
}

function TrendBadge({
  delta,
  goodWhenDown = false,
  emptyTitle = 'Нет данных за прошлый период',
  title,
}: {
  delta: number | null
  goodWhenDown?: boolean
  emptyTitle?: string
  title?: string
}) {
  if (delta === null) {
    return (
      <span
        className="inline-flex cursor-help items-center text-[11px] font-bold text-stone-500 dark:text-stone-400"
        title={emptyTitle}
        aria-label={emptyTitle}
      >
        —
      </span>
    )
  }
  if (Math.abs(delta) < 0.5) {
    return (
      <span
        className="cursor-help text-[10px] font-semibold text-stone-600 dark:text-stone-300 sm:text-[11px]"
        title={title ?? 'Без изменений к прошлому периоду'}
      >
        без изменений
      </span>
    )
  }
  const up = delta > 0
  const good = goodWhenDown ? !up : up
  const Icon = up ? TrendingUp : TrendingDown
  const tone = good
    ? 'bg-emerald-50 text-emerald-700 dark:bg-[#123328] dark:text-[#6ee7b7]'
    : 'bg-red-50 text-red-600 dark:bg-[#3a1515] dark:text-[#fca5a5]'

  return (
    <span
      className={`inline-flex max-w-full cursor-help items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold sm:px-2 sm:text-[11px] ${tone}`}
      title={title ?? `${up ? '+' : '−'}${Math.abs(delta).toFixed(1).replace('.0', '')}% к прошлому периоду`}
    >
      <Icon size={11} className="shrink-0" />
      {up ? '+' : '−'}{Math.abs(delta).toFixed(1).replace('.0', '')}%
    </span>
  )
}

function FuelCellLarge({ diesel, petrol }: { diesel: number; petrol: number }) {
  const d = Number(diesel) || 0
  const p = Number(petrol) || 0
  const showD = Math.abs(d) >= 0.005
  const showP = Math.abs(p) >= 0.005
  if (!showD && !showP) {
    return <span className="text-sm font-semibold text-stone-400 dark:text-stone-500">—</span>
  }
  if (showD && showP) {
    return (
      <div className="flex flex-col items-end gap-0.5 leading-tight tabular-nums sm:flex-row sm:flex-wrap sm:justify-end sm:gap-x-2">
        <span className="whitespace-nowrap text-[13px] font-extrabold" style={{ color: 'var(--fuel-diesel-text)' }}>
          <span className="mr-1 text-[10px] font-bold opacity-75">ДТ</span>
          {num(d)}
        </span>
        <span className="whitespace-nowrap text-[13px] font-extrabold" style={{ color: 'var(--fuel-petrol-text)' }}>
          <span className="mr-1 text-[10px] font-bold opacity-75">Бенз</span>
          {num(p)}
        </span>
      </div>
    )
  }
  return (
    <span
      className="whitespace-nowrap text-[13px] font-extrabold leading-tight tabular-nums"
      style={{ color: showD ? 'var(--fuel-diesel-text)' : 'var(--fuel-petrol-text)' }}
    >
      <span className="mr-1 text-[10px] font-bold opacity-75">{showD ? 'ДТ' : 'Бенз'}</span>
      {num(showD ? d : p)}
    </span>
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
  const navigate = useNavigate()
  const global = profile?.role === 'admin' || profile?.role === 'upo_chief'
  const [gran, setGran] = useState<Gran>('month')
  const [chartFuel, setChartFuel] = useState<ChartFuel>('all')
  const [chartMetric, setChartMetric] = useState<ChartMetric>('used')
  const [unit, setUnit] = useState('')
  const [units, setUnits] = useState<{ id: string; name: string }[]>([])
  const [series, setSeries] = useState<Row[]>([])
  const [balanceSeries, setBalanceSeries] = useState<BalanceRow[]>([])
  const [attention, setAttention] = useState<AttentionPayload | null>(null)
  const [parts, setParts] = useState<Part[]>([])
  const [loading, setLoading] = useState(true)

  const [opFilter, setOpFilter] = useState<OpFilter>('all')
  const [hideIdle, setHideIdle] = useState(false)
  const opRef = useRef<HTMLDivElement | null>(null)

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
  const [chartFrom, chartTo] = useMemo(() => chartRange(gran), [gran])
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
      setBalanceSeries([])
      setAttention(null)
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
    const cf = format(chartFrom, 'yyyy-MM-dd')
    const ct = format(chartTo, 'yyyy-MM-dd')
    const ppf = format(prevFrom, 'yyyy-MM-dd')
    const ppt = format(prevTo, 'yyyy-MM-dd')

    const run = async () => {
      try {
        const [b, c, d, e, prev, att, bal] = await Promise.all([
          supabase.rpc('fuel_stats_series', { p_gran: rpcGran(gran), p_from: cf, p_to: ct, p_unit_ids: scopeUnitIds }),
          supabase.rpc('fuel_stats_breakdown', { p_from: pf, p_to: pt, p_unit_ids: scopeUnitIds }),
          supabase.rpc('fuel_stats_vehicles', { p_unit_ids: scopeUnitIds }),
          supabase.rpc('fuel_stats_by_fuel', { p_from: pf, p_to: pt, p_unit_ids: scopeUnitIds }),
          supabase.rpc('fuel_stats_by_fuel', { p_from: ppf, p_to: ppt, p_unit_ids: scopeUnitIds }),
          supabase.rpc('fuel_stats_attention', { p_from: pf, p_to: pt, p_unit_ids: scopeUnitIds }),
          supabase.rpc('fuel_stats_balance_series', { p_gran: rpcGran(gran), p_from: cf, p_to: ct, p_unit_ids: scopeUnitIds }),
        ])
        if (!alive) return

        const coreErr = b.error || c.error || d?.error || e?.error || prev?.error
        if (coreErr) throw coreErr
        if (att.error) {
          console.warn('Не удалось загрузить данные ленты «Требует внимания»:', att.error)
        }
        if (bal.error) {
          console.warn('Не удалось загрузить остатки для графика:', bal.error)
        }

        setSeries((b.data as Row[]) ?? [])
        setParts((c.data as Part[]) ?? [])
        setAttention(att.error ? null : ((att.data as AttentionPayload) ?? null))
        setBalanceSeries(bal.error ? [] : ((bal.data as BalanceRow[]) ?? []))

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
      } catch (error) {
        if (!alive) return
        console.error('Ошибка загрузки сводки:', error)
        const message =
          error && typeof error === 'object' && 'message' in error
            ? String((error as { message: unknown }).message)
            : 'Не удалось загрузить данные сводки'
        toast.error(message)
        setLoading(false)
      }
    }

    void run()

    return () => {
      alive = false
    }
  }, [gran, scopeUnitIds, from, to, chartFrom, chartTo, prevFrom, prevTo])

  const chartRows = useMemo(() => {
    const meta = CHART_METRIC_META[chartMetric]
    const balanceByBucket = new Map(
      balanceSeries.map((r) => [
        r.bucket,
        { diesel: Number(r.diesel_left) || 0, petrol: Number(r.petrol_left) || 0 },
      ])
    )
    const seriesByBucket = new Map(series.map((r) => [r.bucket, r]))
    const buckets = new Set<string>()
    series.forEach((r) => buckets.add(r.bucket))
    if (chartMetric === 'left') balanceSeries.forEach((r) => buckets.add(r.bucket))

    return [...buckets]
      .sort((a, b) => a.localeCompare(b))
      .map((bucket) => {
        const r = seriesByBucket.get(bucket)
        const bal = balanceByBucket.get(bucket)
        let diesel = 0
        let petrol = 0

        if (chartMetric === 'used') {
          diesel = Number(r?.diesel_used || 0)
          petrol = Number(r?.petrol_used || 0)
        } else if (chartMetric === 'filled') {
          diesel = Number(r?.diesel_filled || 0)
          petrol = Number(r?.petrol_filled || 0)
        } else {
          diesel = bal?.diesel ?? 0
          petrol = bal?.petrol ?? 0
        }

        if (chartFuel === 'diesel') petrol = 0
        if (chartFuel === 'petrol') diesel = 0

        const positiveDiesel = Math.max(0, diesel)
        const positivePetrol = Math.max(0, petrol)
        const segments: ChartSegment[] = []
        if (positiveDiesel > 0) {
          segments.push({ value: positiveDiesel, color: meta.dieselColor, name: meta.dieselName })
        }
        if (positivePetrol > 0) {
          segments.push({ value: positivePetrol, color: meta.petrolColor, name: meta.petrolName })
        }
        const total = positiveDiesel + positivePetrol

        return {
          bucket,
          bars: [{ name: meta.barName, total, segments }] satisfies ChartBar[],
        }
      })
  }, [series, balanceSeries, chartFuel, chartMetric])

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

  const bucketMinWidth = chartRows.length > 16 ? 34 : 58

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
    if (hideIdle) {
      list = list.filter((p) => Number(p.trips) > 0)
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
  }, [parts, search, sortKey, sortDir, byUnitMode, leftByVehicle, leftByUnit, hideIdle])

  const idlePartsCount = useMemo(() => {
    const q = search.trim().toLowerCase()
    return parts.filter(
      (p) =>
        Number(p.trips) === 0 &&
        (!q || p.label.toLowerCase().includes(q) || (p.sublabel || '').toLowerCase().includes(q))
    ).length
  }, [parts, search])

  const partOptions = useMemo<ComboOption[]>(
    () =>
      parts.map((p) => ({
        value: p.id,
        label: p.label,
        sublabel: p.sublabel ?? undefined,
      })),
    [parts],
  )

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

  // Лента «Требует внимания» и оперативный список строятся по активным машинам
  // (fuel_stats_attention), даже если таблица ниже показывает подразделения.
  const attentionVehicles = useMemo(() => attention?.vehicles ?? [], [attention])
  const negativeVehicles = useMemo(
    () => attentionVehicles.filter((v) => Number(v.fuel_left) < 0),
    [attentionVehicles]
  )
  const lowVehicles = useMemo(
    () =>
      attentionVehicles.filter((v) =>
        isLowLeft(Number(v.fuel_left) || 0, Number(v.tank_capacity) || 0)
      ),
    [attentionVehicles]
  )
  const idleVehicles = useMemo(
    () => attentionVehicles.filter((v) => Number(v.trips_count) === 0),
    [attentionVehicles]
  )
  const unclosedUnits = useMemo(() => attention?.unclosed_units ?? [], [attention])
  const unclosedMonthRaw = attention?.unclosed_month ?? ''
  const unclosedMonthKey = unclosedMonthRaw ? unclosedMonthRaw.slice(0, 7) : ''
  const unclosedMonthLabel = unclosedMonthRaw
    ? format(parseISO(unclosedMonthRaw), 'LLLL yyyy', { locale: ru })
    : ''
  const noOrderTrips = Number(attention?.no_order_trips || 0)

  const opItems = useMemo(() => {
    return attentionVehicles
      .map((v) => {
        const left = Number(v.fuel_left || 0)
        const capacity = Number(v.tank_capacity || 0)
        const pct = capacity > 0 ? (left / capacity) * 100 : null
        const negative = left < 0
        const low = isLowLeft(left, capacity)
        const idle = Number(v.trips_count) === 0
        const kind = normalizeFuelType(v.fuel_type)
        const used = partById[v.vehicle_id]
        return {
          ...v,
          left,
          capacity,
          pct,
          negative,
          low,
          idle,
          kind,
          usedDiesel: Number(used?.diesel_used || 0),
          usedPetrol: Number(used?.petrol_used || 0),
          unitShort: (v.unit_name || '').replace(' по охране', ''),
          fuelLabel: kind === 'diesel' ? 'ДТ' : 'Бензин',
        }
      })
      .filter((v) => v.negative || v.low || v.idle)
      .sort((a, b) => {
        const rank = (x: typeof a) => (x.negative ? 0 : x.low ? 1 : 2)
        const diff = rank(a) - rank(b)
        if (diff !== 0) return diff
        if (a.negative && b.negative) return a.left - b.left
        if (a.low && b.low && a.pct !== null && b.pct !== null) return a.pct - b.pct
        return (
          a.unitShort.localeCompare(b.unitShort, 'ru') ||
          a.plate.localeCompare(b.plate, 'ru')
        )
      })
  }, [attentionVehicles, partById])

  const opFilteredItems = useMemo(() => {
    if (opFilter === 'all') return opItems
    return opItems.filter((v) =>
      opFilter === 'negative' ? v.negative : opFilter === 'low' ? v.low : v.idle
    )
  }, [opItems, opFilter])

  const fromIso = format(from, 'yyyy-MM-dd')
  const toIso = format(to, 'yyyy-MM-dd')
  const todayIso = format(new Date(), 'yyyy-MM-dd')

  const focusOp = (filter: OpFilter) => {
    setOpFilter(filter)
    window.requestAnimationFrame(() => {
      opRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  const openVehicleCard = (vehicleId: string) => {
    const month = format(to, 'yyyy-MM')
    navigate(`/trip?m=${month}&v=${encodeURIComponent(vehicleId)}`)
  }

  const dailyChart = gran === 'day' || gran === 'week' || gran === 'month'
  const journalWord = gran === 'day' || gran === 'week' || gran === 'month' ? 'день' : 'месяц'

  const openJournalBucket = (bucket: string) => {
    if (bucket > todayIso) return
    const params = new URLSearchParams()
    const end = dailyChart
      ? bucket
      : format(endOfMonth(parseISO(bucket)), 'yyyy-MM-dd')
    params.set('from', bucket)
    params.set('to', end)
    if (unit) params.set('unit', unit)
    navigate(`/trips?${params.toString()}`)
  }

  const openTripsNoOrder = () => {
    const params = new URLSearchParams()
    params.set('from', fromIso)
    params.set('to', toIso)
    params.set('no_order', '1')
    if (unit) params.set('unit', unit)
    navigate(`/trips?${params.toString()}`)
  }

  const openUnclosedMonth = () => {
    if (!unclosedMonthKey) return
    navigate(`/monthly?month=${unclosedMonthKey}`)
  }

  const handleRowClick = (p: Part) => {
    if (byUnitMode) setUnit(p.id)
    else openVehicleCard(p.id)
  }

  const aDieselUsed = useCountUp(fuelSplit.diesel.used)
  const aPetrolUsed = useCountUp(fuelSplit.petrol.used)
  const aDieselFilled = useCountUp(fuelSplit.diesel.filled)
  const aPetrolFilled = useCountUp(fuelSplit.petrol.filled)
  const aDieselLeft = useCountUp(totalDiesel)
  const aPetrolLeft = useCountUp(totalPetrol)
  const aActiveVehicles = useCountUp(activeVehicles, 500)

  const totalUsed = fuelSplit.diesel.used + fuelSplit.petrol.used
  const totalFilled = fuelSplit.diesel.filled + fuelSplit.petrol.filled
  const dieselShare = totalUsed > 0 ? (fuelSplit.diesel.used / totalUsed) * 100 : 0
  const petrolShare = totalUsed > 0 ? 100 - dieselShare : 0
  const coverage = totalUsed > 0 ? (totalFilled / totalUsed) * 100 : null
  const tankPct = totalCapacity > 0 ? Math.min(100, (totalCapacityStats.knownLeft / totalCapacity) * 100) : null
  const usedDelta = prevTotals.used > 0 ? ((totalUsed - prevTotals.used) / prevTotals.used) * 100 : null
  const filledDelta = prevTotals.filled > 0 ? ((totalFilled - prevTotals.filled) / prevTotals.filled) * 100 : null

  const rangeLabel = `${format(from, 'd MMM', { locale: ru })} — ${format(to, 'd MMM yyyy', { locale: ru })}`
  const prevRangeLabel = `${format(prevFrom, 'd MMM', { locale: ru })} — ${format(prevTo, 'd MMM yyyy', { locale: ru })}`

  const usedDeltaTitle =
    usedDelta !== null
      ? `Расход за прошлый период (${prevRangeLabel}): ${num(prevTotals.used)} л. Текущий период (${rangeLabel}): ${num(totalUsed)} л. Изменение ${usedDelta >= 0 ? '+' : '−'}${Math.abs(usedDelta).toFixed(1)}%.`
      : `Нет данных за прошлый период (${prevRangeLabel}): расход не зарегистрирован, поэтому изменение не рассчитывается.`
  const filledDeltaTitle =
    filledDelta !== null
      ? `Заправлено за прошлый период (${prevRangeLabel}): ${num(prevTotals.filled)} л. Текущий период (${rangeLabel}): ${num(totalFilled)} л. Изменение ${filledDelta >= 0 ? '+' : '−'}${Math.abs(filledDelta).toFixed(1)}%.`
      : `Нет данных за прошлый период (${prevRangeLabel}): заправки не зарегистрированы, поэтому изменение не рассчитывается.`
  const coverageTitle =
    totalUsed > 0
      ? `Покрытие расхода: заправлено ${num(totalFilled)} л относительно израсходованных ${num(totalUsed)} л за период (${Math.round((totalFilled / totalUsed) * 100)}%). 100% — заправки равны расходу; меньше 100% — расход не полностью покрыт заправками; больше 100% — заправлено больше, чем израсходовано.`
      : 'Покрытие расхода: нет данных о расходе за период'
  const capacityMissingTitle =
    totalCapacityStats.total === 0
      ? 'Нет данных о технике в эксплуатации'
      : totalCapacityStats.withCapacity === 0
        ? 'Ёмкость баков не указана ни у одной единицы техники'
        : `Ёмкость указана у ${totalCapacityStats.withCapacity} из ${totalCapacityStats.total} ед. техники`
  const tankTitle =
    tankPct !== null
      ? `${capacityTitle(totalCapacityStats)}. Заполнено ${num(totalCapacityStats.knownLeft)} л из ${num(totalCapacity)} л объёма баков${capacityComplete ? '' : ' (по машинам с указанной ёмкостью)'}.`
      : capacityMissingTitle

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

  const feedItems: {
    key: string
    count: number
    label: string
    sub: string
    subTitle?: string
    action?: () => void
    icon: ReactNode
    tone: string
    iconClass: string
  }[] = [
    {
      key: 'negative',
      count: negativeVehicles.length,
      label: 'Отрицательный остаток',
      sub: shortList(negativeVehicles.map((v) => v.plate)),
      subTitle: negativeVehicles.map((v) => v.plate).join(', '),
      action: () => focusOp('negative'),
      icon: <AlertTriangle size={15} />,
      tone: 'border-red-200 bg-red-50/70 text-red-800 hover:bg-red-50 dark:border-[#5c2a2a] dark:bg-[#2d1717]/80 dark:text-[#fca5a5]',
      iconClass: 'bg-red-100 text-red-700 dark:bg-[#4a1f1f] dark:text-[#fca5a5]',
    },
    {
      key: 'low',
      count: lowVehicles.length,
      label: 'Остаток меньше 15%',
      sub: shortList(lowVehicles.map((v) => v.plate)),
      subTitle: lowVehicles.map((v) => v.plate).join(', '),
      action: () => focusOp('low'),
      icon: <Gauge size={15} />,
      tone: 'border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-50 dark:border-[#6b5420] dark:bg-[#3a2a12]/80 dark:text-[#ffdb92]',
      iconClass: 'bg-amber-100 text-amber-700 dark:bg-[#4a3516] dark:text-[#ffdb92]',
    },
    {
      key: 'unclosed',
      count: unclosedUnits.length,
      label: 'Незакрытый месяц',
      sub: unclosedUnits.length
        ? `${unclosedMonthLabel} · ${unclosedUnits.length} подразд.`
        : unclosedMonthLabel || 'нет данных',
      subTitle: unclosedUnits.length
        ? `${unclosedMonthLabel}: ${unclosedUnits.map((u) => u.name).join(', ')}`
        : undefined,
      action: unclosedUnits.length > 0 ? openUnclosedMonth : undefined,
      icon: <CalendarClock size={15} />,
      tone: 'border-violet-200 bg-violet-50/70 text-violet-800 hover:bg-violet-50 dark:border-[#4c3a6b] dark:bg-[#2a223d]/80 dark:text-[#d8c8ff]',
      iconClass: 'bg-violet-100 text-violet-700 dark:bg-[#3a2d55] dark:text-[#d8c8ff]',
    },
    {
      key: 'no_order',
      count: noOrderTrips,
      label: 'Выезды без приказа',
      sub: noOrderTrips > 0 ? 'открыть журнал за период' : 'за период',
      action: () => openTripsNoOrder(),
      icon: <FileWarning size={15} />,
      tone: 'border-orange-200 bg-orange-50/70 text-orange-800 hover:bg-orange-50 dark:border-[#6b4526] dark:bg-[#3a2615]/80 dark:text-[#ffd0a6]',
      iconClass: 'bg-orange-100 text-orange-700 dark:bg-[#4a301a] dark:text-[#ffd0a6]',
    },
    {
      key: 'idle',
      count: idleVehicles.length,
      label: 'Без выездов',
      sub: shortList(idleVehicles.map((v) => v.plate)),
      subTitle: idleVehicles.map((v) => v.plate).join(', '),
      action: () => focusOp('idle'),
      icon: <Clock3 size={15} />,
      tone: 'border-sky-200 bg-sky-50/70 text-sky-800 hover:bg-sky-50 dark:border-[#2f4a63] dark:bg-[#17283a]/80 dark:text-[#bae6fd]',
      iconClass: 'bg-sky-100 text-sky-700 dark:bg-[#1f3a52] dark:text-[#bae6fd]',
    },
  ]

  return (
    <div className="stats-page space-y-3 sm:space-y-4 animate-fadeIn">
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

      {/* Требует внимания */}
      <div className="card stats-panel min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="stats-icon" style={{ color: '#b45309', background: '#f59e0b18' }}>
              <AlertTriangle size={18} />
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold leading-tight">Требует внимания</h2>
              <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                На {format(to, 'd MMM yyyy', { locale: ru })} · нажмите на показатель, чтобы открыть список
              </p>
            </div>
          </div>
          {attention && (
            <span
              className="stats-chip"
              title={`Проверено активных машин в выбранном охвате: ${attentionVehicles.length}`}
            >
              <CheckCircle size={13} className="shrink-0" />
              Проверено машин: {attentionVehicles.length}
            </span>
          )}
        </div>

        {loading && !attention ? (
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-[52px] rounded-[0.85rem]" />
            ))}
          </div>
        ) : !attention ? (
          <p className="mt-3 text-sm text-stone-500 dark:text-stone-400">
            Нет данных для проверки отклонений
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">
            {feedItems.map((item) =>
              item.count > 0 && item.action ? (
                <button
                  key={item.key}
                  type="button"
                  className={`stats-attn-item ${item.tone}`}
                  onClick={item.action}
                  title={`${item.label}: ${item.subTitle || item.sub} — открыть список`}
                >
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${item.iconClass}`}>
                    {item.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-extrabold leading-tight">
                      {item.label}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] font-medium opacity-80">
                      {item.sub || 'открыть список'}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-0.5">
                    <span className="rounded-full bg-white/85 px-2 py-0.5 text-xs font-extrabold tabular-nums dark:bg-black/30">
                      {item.count}
                    </span>
                    <ChevronRight size={14} className="opacity-60" />
                  </span>
                </button>
              ) : (
                <div
                  key={item.key}
                  className="stats-attn-item border-gray-100 bg-stone-50/40 text-stone-500 dark:border-[#332c29] dark:bg-[#241f1c]/40 dark:text-stone-400"
                  title="Отклонений не обнаружено"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-stone-100 text-stone-500 dark:bg-[#332c29] dark:text-stone-300">
                    <CheckCircle size={15} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-extrabold leading-tight">
                      {item.label}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] font-medium opacity-80">
                      {item.count === 0 ? 'нет' : item.sub}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-white/70 px-2 py-0.5 text-xs font-extrabold tabular-nums dark:bg-black/20">
                    0
                  </span>
                </div>
              )
            )}
          </div>
        )}
      </div>

      {/* KPI */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 lg:grid-cols-4">
        <KpiCard
          key={`расход-${gran}-${unit}-${from.toISOString()}`}
          title="Расход"
          icon={<Fuel size={16} />}
          accent={USED_COLOR}
          delay={0}
          footer={<TrendBadge delta={usedDelta} goodWhenDown title={usedDeltaTitle} emptyTitle={usedDeltaTitle} />}
        >
          <div className="space-y-1">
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
          <div className="mt-2">
            <SplitBar
              parts={[
                { value: fuelSplit.diesel.used, color: DIESEL_COLOR, label: 'ДТ' },
                { value: fuelSplit.petrol.used, color: PETROL_COLOR, label: 'Бензин' },
              ]}
            />
            <div
              className="mt-1.5 flex items-center justify-between gap-2 text-[9px] font-semibold text-stone-600 dark:text-stone-300 sm:text-[10px]"
              title="Доля топлива в общем расходе за выбранный период"
            >
              <span className="flex items-center gap-1">
                <i className="h-1.5 w-1.5 rounded-full sm:h-2 sm:w-2" style={{ background: DIESEL_COLOR }} aria-hidden="true" />
                ДТ {Math.round(dieselShare)}%
              </span>
              <span className="flex items-center gap-1">
                <i className="h-1.5 w-1.5 rounded-full sm:h-2 sm:w-2" style={{ background: PETROL_COLOR }} aria-hidden="true" />
                Бензин {Math.round(petrolShare)}%
              </span>
            </div>
          </div>
        </KpiCard>

        <KpiCard
          key={`заправлено-${gran}-${unit}-${from.toISOString()}`}
          title="Заправлено"
          icon={<Droplets size={16} />}
          accent={FILLED_COLOR}
          delay={70}
          footer={<TrendBadge delta={filledDelta} title={filledDeltaTitle} emptyTitle={filledDeltaTitle} />}
        >
          <div className="space-y-1">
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
          <div className="mt-2">
            <div
              className="flex cursor-help items-center justify-between gap-2 text-[9px] font-semibold text-stone-600 dark:text-stone-300 sm:text-[10px]"
              title={coverageTitle}
            >
              <span>Покрытие расхода</span>
              <span className="tabular-nums">{coverage === null ? '—' : `${Math.round(coverage)}%`}</span>
            </div>
            {coverage !== null && (
              <div className="mt-0.5 cursor-help truncate text-[9px] font-medium text-stone-500 dark:text-stone-400" title={coverageTitle}>
                заправлено {num(totalFilled)} из {num(totalUsed)} л
              </div>
            )}
            <div className="mt-1">
              <MiniBar
                value={Math.min(totalFilled, totalUsed)}
                max={Math.max(totalUsed, 1)}
                color={FILLED_COLOR}
              />
            </div>
          </div>
        </KpiCard>

        <KpiCard
          key={`остаток-${gran}-${unit}-${from.toISOString()}`}
          title="Остаток в баках"
          mobileTitle="Остаток"
          icon={<Gauge size={16} />}
          accent={DIESEL_COLOR}
          delay={140}
          footer={
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2 text-[10px] text-stone-600 dark:text-stone-300 sm:text-[11px]">
                <span className="truncate" title="Суммарный объём баков техники в эксплуатации">
                  <span className="sm:hidden">{capacityComplete ? 'Объём баков' : 'Объём'}</span>
                  <span className="hidden sm:inline">{capacityComplete ? 'Объём баков' : 'Известный объём'}</span>
                </span>
                <b className="shrink-0 font-bold" title={totalCapacity > 0 ? capacityTitle(totalCapacityStats) : capacityMissingTitle}>
                  {totalCapacity > 0 ? `${num(totalCapacity)} л` : '—'}
                </b>
              </div>
              {!capacityComplete && (
                <div
                  className="truncate text-[9px] font-medium text-stone-500 dark:text-stone-400"
                  title={capacityMissingTitle}
                >
                  {totalCapacityStats.total === 0 || totalCapacityStats.withCapacity === 0
                    ? '—'
                    : `у ${totalCapacityStats.withCapacity} из ${totalCapacityStats.total} ед.`}
                </div>
              )}
            </div>
          }
        >
          <div className="space-y-1">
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
          <div className="mt-2">
            <div
              className="flex cursor-help items-center justify-between gap-2 text-[9px] font-semibold text-stone-600 dark:text-stone-300 sm:text-[10px]"
              title={tankTitle}
            >
              <span className="truncate">
                <span className="sm:hidden">Заполнено</span>
                <span className="hidden sm:inline">
                  {capacityComplete ? 'Заполнено баков' : 'Заполнено известных баков'}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">
                {tankPct === null ? '—' : `${capacityComplete ? '' : '≈ '}${Math.round(tankPct)}%`}
              </span>
            </div>
            {tankPct !== null && (
              <div className="mt-1">
                <MiniBar
                  value={totalCapacityStats.knownLeft}
                  max={Math.max(totalCapacity, 1)}
                  color={DIESEL_COLOR}
                />
              </div>
            )}
          </div>
        </KpiCard>

        <KpiCard
          key={`эксплуатация-${gran}-${unit}-${from.toISOString()}`}
          title="В эксплуатации"
          mobileTitle="В работе"
          icon={<CheckCircle size={16} />}
          accent={ACTIVE_COLOR}
          delay={210}
          footer={
            <div className="flex items-center justify-between gap-2 text-[10px] text-stone-600 dark:text-stone-300 sm:text-[11px]">
              <span className="truncate">
                <span className="sm:hidden">Подразд.: {fleet.length}</span>
                <span className="hidden sm:inline">Подразделений: {fleet.length}</span>
              </span>
              <b className="shrink-0 font-bold">
                {vehRows.length > 0 ? (
                  <>
                    <span className="sm:hidden">вне: {Math.max(0, vehRows.length - activeVehicles)}</span>
                    <span className="hidden sm:inline">
                      вне экспл.: {Math.max(0, vehRows.length - activeVehicles)}
                    </span>
                  </>
                ) : (
                  <span title="Нет данных о технике в эксплуатации" aria-label="Нет данных о технике в эксплуатации">
                    —
                  </span>
                )}
              </b>
            </div>
          }
        >
          <div className="flex items-baseline gap-1.5">
            <span className="stats-big-value text-stone-800 dark:text-stone-100">
              {Math.round(aActiveVehicles)}
            </span>
            <span className="text-xs font-bold text-stone-500 dark:text-stone-400 sm:text-sm">
              из {vehRows.length} ед.
            </span>
          </div>
          <div className="mt-2.5">
            <MiniBar value={activeVehicles} max={Math.max(vehRows.length, 1)} color={ACTIVE_COLOR} />
          </div>
        </KpiCard>
      </div>

      {/* График */}
      <div className="grid grid-cols-1 gap-4 lg:gap-5">
        <div className="card stats-panel min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="stats-icon" style={{ color: '#0ea5e9', background: '#0ea5e918' }}>
                <BarChart3 size={18} />
              </span>
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold leading-tight">Динамика расхода, заправок и остатков</h2>
                <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                  {CHART_METRIC_META[chartMetric].hint}
                  {gran === 'month' ? ' · по дням месяца' : ''}
                </p>
              </div>
            </div>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end">
              <div className="stats-seg grid w-full grid-cols-3 gap-1 sm:w-auto" title="Показатель графика">
                {(['used', 'filled', 'left'] as ChartMetric[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setChartMetric(m)}
                    title={CHART_METRIC_META[m].hint}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all duration-200 ${
                      chartMetric === m
                        ? 'bg-white text-[#8a1c2b] shadow-soft dark:bg-[#3a2a28] dark:text-[#ffb4a8]'
                        : 'text-stone-600 hover:text-stone-800 dark:text-stone-300 dark:hover:text-white'
                    }`}
                  >
                    <span className="hidden sm:inline">{CHART_METRIC_META[m].label}</span>
                    <span className="sm:hidden">{CHART_METRIC_META[m].short}</span>
                  </button>
                ))}
              </div>
              <div className="stats-seg grid w-full grid-cols-3 gap-1 sm:w-auto" title="Топливо">
                {[
                  { id: 'all' as ChartFuel, label: 'Оба' },
                  { id: 'diesel' as ChartFuel, label: 'Дизель' },
                  { id: 'petrol' as ChartFuel, label: 'Бензин' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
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
                    type="button"
                    onClick={() => setGran(t.id)}
                    title={t.id === 'month' ? 'Месяц: разбивка по дням' : undefined}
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

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-semibold text-stone-600 dark:text-stone-300">
            {chartFuel !== 'petrol' && (
              <span className="flex items-center gap-1.5">
                <i className="h-2.5 w-2.5 rounded-sm" style={{ background: CHART_METRIC_META[chartMetric].dieselColor }} />{' '}
                {CHART_METRIC_META[chartMetric].dieselName}
              </span>
            )}
            {chartFuel !== 'diesel' && (
              <span className="flex items-center gap-1.5">
                <i className="h-2.5 w-2.5 rounded-sm" style={{ background: CHART_METRIC_META[chartMetric].petrolColor }} />{' '}
                {CHART_METRIC_META[chartMetric].petrolName}
              </span>
            )}
            <span className="ml-auto hidden text-[10px] font-medium text-stone-500 dark:text-stone-400 sm:inline">
              Нажмите на столбец или дату, чтобы открыть журнал{journalWord === 'день' ? ' за день' : ' за месяц'}
            </span>
          </div>

          {loading ? (
            <div className="mt-4 h-56">
              <div className="flex h-full items-end gap-2 pt-6">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="flex min-w-[20px] flex-1 flex-col justify-end gap-2">
                    <Skeleton className="w-full" style={{ height: `${25 + (i % 5) * 12}%` }} />
                    <Skeleton className="mx-auto h-3 w-8" />
                  </div>
                ))}
              </div>
            </div>
          ) : chartRows.length === 0 ? (
            <div className="mt-3 grid h-56 place-items-center text-center">
              <div>
                <BarChart3 className="mx-auto mb-2 text-stone-400 dark:text-stone-500" size={28} />
                <p className="text-sm text-stone-500 dark:text-stone-400">Нет данных за выбранный период</p>
              </div>
            </div>
          ) : (
            <div className="chart-fade mt-4" key={`${gran}-${chartMetric}-${chartFuel}-${chartRows.length}`}>
              <div className="flex min-w-0 gap-2">
                <div className="flex h-56 w-9 shrink-0 flex-col justify-between pb-0 pt-7 text-right text-[10px] font-semibold tabular-nums text-stone-500 dark:text-stone-400">
                  {chartTicks.map((t) => (
                    <span key={t.top} className="leading-none">
                      {num(Math.round(t.value))}
                    </span>
                  ))}
                </div>
                <div className="stats-scroll min-w-0 flex-1 overflow-x-auto pb-1">
                  <div style={{ minWidth: Math.max(chartRows.length * bucketMinWidth, 300) }}>
                    <div className="relative h-56 pt-7">
                      <div className="absolute inset-x-0 bottom-0 top-7">
                        {chartTicks.map((t) => (
                          <div
                            key={t.top}
                            className="absolute inset-x-0 border-t border-dashed border-gray-100 dark:border-[#332c29]"
                            style={{ top: `${t.top}%` }}
                          />
                        ))}
                        <div className="absolute inset-0 flex items-end gap-1">
                          {chartRows.map((row, idx) => {
                            const future = row.bucket > todayIso
                            const pointLabel = dailyChart
                              ? format(parseISO(row.bucket), 'dd.MM.yyyy')
                              : format(parseISO(row.bucket), 'LLLL yyyy', { locale: ru })
                            return (
                              <button
                                key={row.bucket}
                                type="button"
                                disabled={future}
                                onClick={() => openJournalBucket(row.bucket)}
                                className={`group flex h-full flex-1 items-end justify-center animate-growUp ${
                                  future ? 'cursor-default' : 'cursor-pointer'
                                }`}
                                style={{ minWidth: bucketMinWidth, animationDelay: `${idx * 18}ms` }}
                                title={
                                  future
                                    ? `${pointLabel}: дата ещё не наступила`
                                    : `Открыть журнал выездов за ${pointLabel}`
                                }
                                aria-label={
                                  future
                                    ? `${pointLabel}: дата ещё не наступила`
                                    : `Открыть журнал выездов за ${pointLabel}`
                                }
                              >
                                {row.bars.map((bar) => (
                                  <div
                                    key={bar.name}
                                    className="relative flex h-full w-full max-w-[28px] flex-col items-center justify-end"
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
                                          className="flex w-full flex-col-reverse overflow-hidden rounded-t-[5px] transition-all duration-200 group-hover:brightness-110 group-focus-visible:ring-2 group-focus-visible:ring-[#b8272f]/40"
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
                                    {!future && (
                                      <div
                                        className="pointer-events-none absolute left-1/2 z-30 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-gray-900 px-2.5 py-1.5 text-[10px] font-semibold text-white shadow-lg group-hover:block group-focus-visible:block dark:bg-black"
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
                                        <div className="mt-0.5 border-t border-white/15 pt-0.5 text-[9px] font-medium text-white/70">
                                          Нажмите, чтобы открыть журнал {dailyChart ? 'за день' : 'за месяц'}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    </div>
                    <div className="flex gap-1 pl-0">
                      {chartRows.map((row) => {
                        const future = row.bucket > todayIso
                        return (
                          <button
                            key={row.bucket}
                            type="button"
                            disabled={future}
                            onClick={() => openJournalBucket(row.bucket)}
                            className={`flex-1 pt-1.5 text-center text-[11px] font-semibold ${
                              future
                                ? 'cursor-default text-stone-400 dark:text-stone-500'
                                : 'text-stone-600 hover:text-[#8a1c2b] dark:text-stone-300 dark:hover:text-[#ffb4a8]'
                            }`}
                            style={{ minWidth: bucketMinWidth }}
                            title={future ? undefined : `Открыть журнал за ${format(parseISO(row.bucket), 'dd.MM.yyyy')}`}
                          >
                            {bucketLabel(row.bucket, gran)}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>

        {/* Оперативная информация */}
        <div
          ref={opRef}
          className="card stat-card stats-panel flex min-w-0 scroll-mt-24 flex-col animate-slideUp"
          style={{ animationDelay: '100ms' }}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="stats-icon" style={{ color: PETROL_COLOR, background: `${PETROL_COLOR}18` }}>
                <AlertTriangle size={18} />
              </span>
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold leading-tight">Оперативная информация</h2>
                <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                  Машины с отклонениями: отрицательный остаток, остаток &lt; 15%, без выездов за период
                  {attention
                    ? ` · ${opFilteredItems.length}${opFilter !== 'all' ? ` из ${opItems.length}` : ''}`
                    : ''}
                </p>
              </div>
            </div>
            {opFilter !== 'all' && (
              <button
                type="button"
                className="stats-chip cursor-pointer hover:border-[#f3c9c6] hover:text-[#8a1c2b] dark:hover:border-[#6b3a3a] dark:hover:text-[#ffb4a8]"
                onClick={() => setOpFilter('all')}
              >
                Показать все отклонения
              </button>
            )}
          </div>

          {attention && opItems.length > 0 && (
            <div className="stats-seg mt-3 inline-flex flex-wrap gap-1 self-start" title="Фильтр оперативного списка">
              {(
                [
                  { id: 'all' as OpFilter, label: 'Все', count: opItems.length },
                  { id: 'negative' as OpFilter, label: 'Отрицательный', count: negativeVehicles.length },
                  { id: 'low' as OpFilter, label: '< 15%', count: lowVehicles.length },
                  { id: 'idle' as OpFilter, label: 'Без выездов', count: idleVehicles.length },
                ]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setOpFilter(f.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all duration-200 ${
                    opFilter === f.id
                      ? 'bg-white text-[#8a1c2b] shadow-soft dark:bg-[#3a2a28] dark:text-[#ffb4a8]'
                      : 'text-stone-600 hover:text-stone-800 dark:text-stone-300 dark:hover:text-white'
                  }`}
                >
                  {f.label} <span className="tabular-nums opacity-75">{f.count}</span>
                </button>
              ))}
            </div>
          )}

          <div className="stats-scroll mt-3 max-h-[30rem] overflow-y-auto pr-1">
            {loading && !attention && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="space-y-2 rounded-xl border border-gray-100 p-3 dark:border-[#332c29]">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/2" />
                    <Skeleton className="h-8 w-full" />
                  </div>
                ))}
              </div>
            )}
            {!loading && !attention && (
              <p className="py-4 text-sm text-stone-500 dark:text-stone-400">Нет данных об отклонениях</p>
            )}
            {attention && opItems.length === 0 && (
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-4 text-sm text-emerald-800 dark:border-[#1f4a3a] dark:bg-[#122b22] dark:text-[#86efac]">
                <div className="flex items-start gap-2.5">
                  <CheckCircle size={18} className="mt-0.5 shrink-0" />
                  <div>
                    <div className="font-bold">Отклонений по машинам нет</div>
                    <p className="mt-0.5 text-xs opacity-85">
                      Отрицательных остатков, остатка ниже 15% и машин без выездов за период не обнаружено.
                    </p>
                  </div>
                </div>
              </div>
            )}
            {attention && opItems.length > 0 && opFilteredItems.length === 0 && (
              <div className="rounded-xl border border-dashed border-gray-200 p-4 text-sm text-stone-500 dark:border-[#3d342f] dark:text-stone-400">
                По выбранному отклонению машин нет.
                <button
                  type="button"
                  className="ml-2 font-bold text-[#8a1c2b] hover:underline dark:text-[#ffa294]"
                  onClick={() => setOpFilter('all')}
                >
                  Показать все отклонения
                </button>
              </div>
            )}
            {opFilteredItems.length > 0 && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {opFilteredItems.map((v, idx) => {
                  const pct = v.pct
                  const pctText = pct === null ? null : `${Math.round(pct)}%`
                  const kindColor = v.kind === 'diesel' ? DIESEL_COLOR : PETROL_COLOR
                  const usedValue = v.kind === 'diesel' ? v.usedDiesel : v.usedPetrol
                  const leftColor = v.negative
                    ? '#dc2626'
                    : v.kind === 'diesel'
                      ? 'var(--fuel-diesel-text)'
                      : 'var(--fuel-petrol-text)'
                  return (
                    <div
                      key={v.vehicle_id}
                      role="button"
                      tabIndex={0}
                      onClick={() => openVehicleCard(v.vehicle_id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          openVehicleCard(v.vehicle_id)
                        }
                      }}
                      className="stats-op-row stats-clickable items-start rounded-xl border border-gray-100 bg-stone-50/50 text-left hover:border-[#f3c9c6] dark:border-[#332c29] dark:bg-[#241f1c]/60 dark:hover:border-[#6b3a3a] animate-slideUp"
                      style={{ animationDelay: `${idx * 22}ms` }}
                      title="Открыть карточку машины"
                    >
                      <span
                        className="stats-icon-sm mt-0.5 shrink-0"
                        style={{
                          color: v.negative ? '#dc2626' : USED_COLOR,
                          background: v.negative ? '#dc262618' : `${USED_COLOR}18`,
                        }}
                      >
                        <Fuel size={14} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="truncate text-[13px] font-bold leading-tight" title={v.plate}>
                                {v.plate}
                              </span>
                              {v.negative && (
                                <span className="rounded-md bg-red-50 px-1.5 py-0.5 text-[9px] font-bold leading-tight text-red-700 dark:bg-[#3a1515] dark:text-[#fca5a5]">
                                  Отрицательный
                                </span>
                              )}
                              {v.low && (
                                <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold leading-tight text-amber-700 dark:bg-[#3a2a12] dark:text-[#f6c96f]">
                                  Остаток &lt; 15%
                                </span>
                              )}
                              {v.idle && (
                                <span className="rounded-md bg-sky-50 px-1.5 py-0.5 text-[9px] font-bold leading-tight text-sky-700 dark:bg-[#17283a] dark:text-[#bae6fd]">
                                  Без выездов
                                </span>
                              )}
                            </div>
                            <div
                              className="mt-0.5 truncate text-[10px] text-stone-500 dark:text-stone-400"
                              title={`${v.brand} · ${v.unit_name}`}
                            >
                              {v.brand} · {v.unitShort}
                            </div>
                          </div>
                          {pctText !== null && (
                            <span
                              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold leading-tight tabular-nums ${
                                v.negative
                                  ? 'bg-red-50 text-red-700 dark:bg-[#3a1515] dark:text-[#fca5a5]'
                                  : v.low
                                    ? 'bg-amber-50 text-amber-700 dark:bg-[#3a2a12] dark:text-[#f6c96f]'
                                    : 'bg-stone-100 text-stone-600 dark:bg-[#332c29] dark:text-stone-300'
                              }`}
                              title={`Остаток ${num(v.left)} л из ёмкости бака ${num(v.capacity)} л`}
                            >
                              {pctText}
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 grid grid-cols-2 gap-2">
                          <div className="min-w-0">
                            <div className="text-[9px] font-bold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                              Расход за период
                            </div>
                            <div className="mt-0.5 flex items-baseline gap-1 whitespace-nowrap">
                              <i
                                className="h-1.5 w-1.5 shrink-0 rounded-full"
                                style={{ background: kindColor }}
                              />
                              <span
                                className="text-[13px] font-extrabold leading-tight tabular-nums"
                                style={{
                                  color:
                                    v.kind === 'diesel'
                                      ? 'var(--fuel-diesel-text)'
                                      : 'var(--fuel-petrol-text)',
                                }}
                              >
                                {v.fuelLabel} {num(usedValue)}
                              </span>
                              <span className="text-[9px] font-semibold text-stone-500 dark:text-stone-400">л</span>
                            </div>
                          </div>
                          <div className="min-w-0">
                            <div className="text-[9px] font-bold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                              Остаток
                            </div>
                            <div
                              className="mt-0.5 flex items-baseline gap-1 whitespace-nowrap"
                              title={`Остаток на ${format(to, 'dd.MM.yyyy')}`}
                            >
                              <span
                                className="text-[13px] font-extrabold leading-tight tabular-nums"
                                style={{ color: leftColor }}
                              >
                                {num(v.left)}
                              </span>
                              <span className="text-[9px] font-semibold text-stone-500 dark:text-stone-400">
                                л · выездов: {v.trips_count ?? 0}
                              </span>
                            </div>
                          </div>
                        </div>
                        {v.capacity > 0 && (
                          <div className="mt-1.5">
                            <MiniBar
                              value={Math.max(0, v.left)}
                              max={Math.max(v.capacity, 1)}
                              color={v.negative ? '#dc2626' : v.low ? PETROL_COLOR : FILLED_COLOR}
                              height={5}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Детальная таблица */}
      <div className="card stats-panel min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="stats-icon" style={{ color: USED_COLOR, background: `${USED_COLOR}18` }}>
              {byUnitMode ? <Truck size={18} /> : <FireTruckIcon size={18} />}
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold leading-tight">
                {byUnitMode ? 'Подразделения' : 'Машины'}
              </h2>
              <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                {search ? `Найдено: ${sortedParts.length}` : `Записей: ${sortedParts.length}`}
                {hideIdle && idlePartsCount > 0 ? ` · скрыто без выездов: ${idlePartsCount}` : ''}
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
            <label
              className="stats-toggle"
              title={
                byUnitMode
                  ? 'Скрыть подразделения без выездов за выбранный период'
                  : 'Скрыть машины без движения (выездов) за выбранный период'
              }
            >
              <input
                type="checkbox"
                className="h-4 w-4 accent-[#8a1c2b] dark:accent-[#ffb4a8]"
                checked={hideIdle}
                onChange={(e) => setHideIdle(e.target.checked)}
              />
              <EyeOff size={14} className="shrink-0" />
              <span>{byUnitMode ? 'Скрыть без выездов' : 'Скрыть без движения'}</span>
              {idlePartsCount > 0 && (
                <span className="stats-mini-badge tabular-nums">{idlePartsCount}</span>
              )}
            </label>
            <SearchCombobox
              wrapperClassName="w-full sm:w-64"
              inputClassName="text-sm"
              value={search}
              onChange={setSearch}
              onSelect={(o) => setSearch(o.label)}
              options={partOptions}
              placeholder={byUnitMode ? 'Поиск подразделения...' : 'Поиск машины...'}
              ariaLabel="Поиск"
              emptyText="Ничего не найдено"
              clearable
            />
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
            <p className="text-sm text-stone-500 dark:text-stone-400">
              {search
                ? 'Ничего не найдено'
                : hideIdle && idlePartsCount > 0
                  ? byUnitMode
                    ? 'Нет подразделений с выездами за период'
                    : 'Нет машин с выездами за период'
                  : 'Нет данных за период'}
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
              {search && (
                <button
                  className="text-xs font-bold text-[#8a1c2b] hover:underline dark:text-[#ffa294]"
                  onClick={() => setSearch('')}
                >
                  Сбросить поиск
                </button>
              )}
              {hideIdle && idlePartsCount > 0 && (
                <button
                  className="text-xs font-bold text-[#8a1c2b] hover:underline dark:text-[#ffa294]"
                  onClick={() => setHideIdle(false)}
                >
                  Показать все
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Мобильный вид */}
            <div className="mt-4 space-y-3 lg:hidden">
              {sortedParts.map((p, idx) => {
                const info = infoFor(p)
                const activeCount = byUnitMode ? (fleetById[p.id]?.active ?? 0) : 1
                const capInfo = capacityInfoFor(p.id)
                const capComplete = isCapacityComplete(capInfo)
                const pct = capInfo.capacity > 0 ? fillOf(capInfo.knownLeft, capInfo.capacity) : null
                return (
                  <div
                    key={p.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleRowClick(p)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        handleRowClick(p)
                      }
                    }}
                    className="stats-clickable rounded-xl border border-gray-100 p-3 space-y-2.5 hover:border-[#f3c9c6] dark:hover:border-[#6b3a3a] animate-slideUp"
                    style={{ animationDelay: `${idx * 30}ms` }}
                    title={byUnitMode ? 'Показать машины подразделения' : 'Открыть карточку машины'}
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
                            onClick={(e) => {
                              e.stopPropagation()
                              void runExport(
                                [{ id: p.id, name: fleetById[p.id]?.name ?? p.label }],
                                `row-${p.id}`
                              )
                            }}
                            onKeyDown={(e) => e.stopPropagation()}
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
            <div className="mt-4 hidden lg:block">
              <table className="table-bordered table-hoverable w-full text-sm">
                <thead>
                  <tr>
                    <th className="text-left">
                      <button
                        type="button"
                        className="flex items-center gap-1 text-left hover:text-stone-700 dark:hover:text-stone-200"
                        onClick={() => toggleSort('label')}
                      >
                        {byUnitMode ? 'Подразделение' : 'Машина'} {sortIcon('label')}
                      </button>
                    </th>
                    <th className="text-center">
                      <span className="block">Расход, л</span>
                      <span className="mt-0.5 flex justify-center gap-1 normal-case">
                        <button type="button" className="stats-sort" onClick={() => toggleSort('diesel_used')}>ДТ {sortIcon('diesel_used')}</button>
                        <button type="button" className="stats-sort" onClick={() => toggleSort('petrol_used')}>Бенз {sortIcon('petrol_used')}</button>
                      </span>
                    </th>
                    <th className="text-center">
                      <span className="block">Заправка, л</span>
                      <span className="mt-0.5 flex justify-center gap-1 normal-case">
                        <button type="button" className="stats-sort" onClick={() => toggleSort('diesel_filled')}>ДТ {sortIcon('diesel_filled')}</button>
                        <button type="button" className="stats-sort" onClick={() => toggleSort('petrol_filled')}>Бенз {sortIcon('petrol_filled')}</button>
                      </span>
                    </th>
                    <th className="text-center">
                      <span className="block">Остаток, л</span>
                      <span className="mt-0.5 flex justify-center gap-1 normal-case">
                        <button type="button" className="stats-sort" onClick={() => toggleSort('diesel_left')}>ДТ {sortIcon('diesel_left')}</button>
                        <button type="button" className="stats-sort" onClick={() => toggleSort('petrol_left')}>Бенз {sortIcon('petrol_left')}</button>
                      </span>
                    </th>
                    <th
                      className="text-center"
                      title="Заполнение по машинам с указанной ёмкостью бака; ≈ — ёмкость указана не для всей техники"
                    >
                      Баки
                    </th>
                    <th className="text-center">Ед.</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedParts.map((p, idx) => {
                    const info = infoFor(p)
                    const activeCount = byUnitMode ? (fleetById[p.id]?.active ?? 0) : 1
                    const capInfo = capacityInfoFor(p.id)
                    const capComplete = isCapacityComplete(capInfo)
                    const pct = capInfo.capacity > 0 ? fillOf(capInfo.knownLeft, capInfo.capacity) : null
                    return (
                      <tr
                        key={p.id}
                        tabIndex={0}
                        onClick={() => handleRowClick(p)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            handleRowClick(p)
                          }
                        }}
                        className={`stats-table-row-click row-animate ${idx % 2 === 1 ? 'zebra-row' : ''}`}
                        style={{ animationDelay: `${idx * 25}ms` }}
                        title={byUnitMode ? 'Показать машины подразделения' : 'Открыть карточку машины'}
                      >
                        <td className="text-left">
                          <div className="flex items-center gap-1.5">
                            <span className="block min-w-0 truncate text-sm font-bold">{p.label}</span>
                            {byUnitMode && (
                              <button
                                type="button"
                                className="stats-row-export"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void runExport(
                                    [{ id: p.id, name: fleetById[p.id]?.name ?? p.label }],
                                    `row-${p.id}`
                                  )
                                }}
                                onKeyDown={(e) => e.stopPropagation()}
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
                          {p.sublabel && (
                            <span className="block truncate text-xs font-normal text-stone-500 dark:text-stone-400">
                              {p.sublabel}
                            </span>
                          )}
                        </td>
                        <td className="text-right">
                          <FuelCellLarge diesel={p.diesel_used} petrol={p.petrol_used} />
                        </td>
                        <td className="text-right">
                          <FuelCellLarge diesel={p.diesel_filled} petrol={p.petrol_filled} />
                        </td>
                        <td className="text-right">
                          <FuelCellLarge diesel={info.diesel} petrol={info.petrol} />
                        </td>
                        <td className="text-center">
                          <FillCell
                            pct={pct}
                            approx={pct !== null && !capComplete}
                            title={capacityTitle(capInfo)}
                          />
                        </td>
                        <td className="text-center text-sm font-extrabold text-stone-700 dark:text-stone-200">
                          {activeCount}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-stone-50 font-bold dark:bg-[#241f1c]">
                    <td className="text-left text-base font-extrabold text-stone-800 dark:text-stone-100">Итого:</td>
                    <td className="text-right">
                      <FuelCellLarge diesel={fuelSplit.diesel.used} petrol={fuelSplit.petrol.used} />
                    </td>
                    <td className="text-right">
                      <FuelCellLarge diesel={fuelSplit.diesel.filled} petrol={fuelSplit.petrol.filled} />
                    </td>
                    <td className="text-right">
                      <FuelCellLarge diesel={totalDiesel} petrol={totalPetrol} />
                    </td>
                    <td className="text-center">
                      <FillCell
                        pct={tankPct}
                        approx={tankPct !== null && !capacityComplete}
                        title={capacityTitle(totalCapacityStats)}
                      />
                    </td>
                    <td className="text-center text-base font-extrabold text-stone-800 dark:text-stone-100">
                      {activeVehicles}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
