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

const EMPTY_INFO: LeftInfo = { diesel: 0, petrol: 0 }
const EMPTY_SPLIT: FuelSplit = { diesel: { filled: 0, used: 0 }, petrol: { filled: 0, used: 0 } }

const USED_COLOR = '#e5484d'
const FILLED_COLOR = '#1fa38a'
const DIESEL_COLOR = '#3b82f6'
const DIESEL_FILL_COLOR = '#0ea5e9'
const PETROL_COLOR = '#f59e0b'
const PETROL_FILL_COLOR = '#10b981'
const ACTIVE_COLOR = '#10b981'

const num = (v: number) => Number(v).toLocaleString('ru-RU', { maximumFractionDigits: 2 })

const TABS: { id: Gran; label: string }[] = [
  { id: 'day', label: 'Сутки' },
  { id: 'week', label: '7 дней' },
  { id: 'month', label: 'Месяц' },
  { id: 'quarter', label: '3 мес.' },
  { id: 'halfyear', label: '6 мес.' },
  { id: 'year', label: 'Год' },
]

function periodLabel(g: Gran): string {
  if (g === 'day') return 'за сегодня'
  if (g === 'week') return 'за 7 дней'
  if (g === 'month') return 'за месяц'
  if (g === 'quarter') return 'за 3 месяца'
  if (g === 'halfyear') return 'за 6 месяцев'
  return 'за год'
}

function rpcGran(g: Gran): 'day' | 'week' | 'month' | 'year' {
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

function Ring({
  value,
  label,
  color,
  color2,
  gradientId,
  size = 60,
  stroke = 7,
}: {
  value: number
  label: string
  color: string
  color2: string
  gradientId: string
  size?: number
  stroke?: number
}) {
  const safe = Number.isFinite(value) ? value : 0
  const pct = Math.max(0, Math.min(100, safe))
  const r = (size - stroke) / 2
  const circumference = 2 * Math.PI * r

  return (
    <div className="flex shrink-0 flex-col items-center gap-1" role="img" aria-label={`${label}: ${Math.round(pct)}%`}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={color} />
              <stop offset="100%" stopColor={color2} />
            </linearGradient>
          </defs>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={stroke}
            stroke="currentColor"
            className="text-stone-100 dark:text-[#332c29]"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference - (pct / 100) * circumference}
            style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
        </svg>
        <div className="absolute inset-0 grid place-items-center" aria-hidden="true">
          <span className="text-[13px] font-extrabold leading-none tabular-nums">
            {Math.round(pct)}
            <span className="text-[8px] font-bold">%</span>
          </span>
        </div>
      </div>
      <span className="text-[9px] font-bold uppercase tracking-wide text-gray-400">{label}</span>
    </div>
  )
}

function DualRing({ prefix, a, b }: { prefix: string; a: { pct: number; cap: string }; b: { pct: number; cap: string } }) {
  return (
    <div className="flex shrink-0 items-center gap-2.5">
      <Ring value={a.pct} label={a.cap} color={DIESEL_COLOR} color2={DIESEL_FILL_COLOR} gradientId={`${prefix}-d`} size={48} stroke={6} />
      <Ring value={b.pct} label={b.cap} color={PETROL_COLOR} color2={PETROL_FILL_COLOR} gradientId={`${prefix}-p`} size={48} stroke={6} />
    </div>
  )
}

function CompareBar({ label, filled, used, dotColor }: { label: string; filled: number; used: number; dotColor: string }) {
  const max = Math.max(filled, used, 1)
  const fillPct = (filled / max) * 100
  const usePct = (used / max) * 100
  const diff = filled - used
  const ok = diff >= 0
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-gray-500">
          <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: dotColor }} />
          {label}
        </span>
        <span className={`text-[11px] font-extrabold tabular-nums ${ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
          {ok ? '+' : '−'}{num(Math.abs(diff))} л
        </span>
      </div>
      <div className="relative h-2.5 overflow-hidden rounded-full bg-gray-100 dark:bg-[#332c29]">
        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${fillPct}%`, background: ok ? FILLED_COLOR : USED_COLOR }} />
        <div className="absolute inset-y-[-2px] w-[2px] bg-gray-800 dark:bg-white" style={{ left: `calc(${usePct}% - 1px)` }} title={`расход: ${num(used)} л`} />
      </div>
      <div className="flex justify-between text-[9px] font-semibold text-gray-400">
        <span>заправлено {num(filled)} л</span>
        <span>расход {num(used)} л</span>
      </div>
    </div>
  )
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

function KpiFuelRow({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-gray-500">
        <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
        {label}
      </span>
      <span className="text-[19px] font-extrabold leading-none tabular-nums" style={{ color }}>
        {num(value)}
        <span className="ml-0.5 text-[10px] font-bold opacity-70">л</span>
      </span>
    </div>
  )
}

function KpiCard({
  title,
  icon,
  accent,
  badge,
  ring,
  footer,
  delay = 0,
  children,
}: {
  title: string
  icon: ReactNode
  accent: string
  badge?: string
  ring?: ReactNode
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
            <span className="truncate text-[13px] font-bold text-gray-600">{title}</span>
          </div>
          {badge && <span className="stats-mini-badge">{badge}</span>}
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">{children}</div>
          {ring}
        </div>
        {footer && <div className="mt-3 border-t border-gray-100/80 pt-2.5">{footer}</div>}
      </div>
    </div>
  )
}

function TrendBadge({ delta, goodWhenDown = false }: { delta: number | null; goodWhenDown?: boolean }) {
  if (delta === null) {
    return <span className="text-[11px] font-medium text-gray-400">нет данных за прошлый период</span>
  }
  if (Math.abs(delta) < 0.5) {
    return <span className="text-[11px] font-semibold text-gray-500">без изменений</span>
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
      <div className="text-base font-extrabold" style={{ color: DIESEL_COLOR }}>
        <span className="mr-1 text-[11px] font-bold opacity-80">ДТ</span>
        {num(diesel)}
      </div>
      <div className="text-base font-extrabold" style={{ color: PETROL_COLOR }}>
        <span className="mr-1 text-[11px] font-bold opacity-80">Бенз</span>
        {num(petrol)}
      </div>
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

  const capacityByUnit = useMemo(() => {
    const m: Record<string, number> = {}
    for (const r of vehRows) {
      if (!r.is_active) continue
      m[r.unit_id] = (m[r.unit_id] ?? 0) + Number(r.tank_capacity || 0)
    }
    return m
  }, [vehRows])

  const capacityByVehicle = useMemo(() => {
    const m: Record<string, number> = {}
    for (const r of vehRows) m[r.vehicle_id] = Number(r.tank_capacity || 0)
    return m
  }, [vehRows])

  const totalCapacity = useMemo(
    () => vehRows.reduce((sum, r) => sum + (r.is_active ? Number(r.tank_capacity || 0) : 0), 0),
    [vehRows]
  )

  const capacityByKind = useMemo(() => {
    let d = 0
    let p = 0
    for (const r of vehRows) {
      if (!r.is_active) continue
      if (normalizeFuelType(r.fuel_type) === 'diesel') d += Number(r.tank_capacity || 0)
      else p += Number(r.tank_capacity || 0)
    }
    return { diesel: d, petrol: p }
  }, [vehRows])
  const capacityByUnitDiesel = useMemo(() => {
    const m: Record<string, number> = {}
    for (const r of vehRows) {
      if (!r.is_active || normalizeFuelType(r.fuel_type) !== 'diesel') continue
      m[r.unit_id] = (m[r.unit_id] ?? 0) + Number(r.tank_capacity || 0)
    }
    return m
  }, [vehRows])

  const capacityByUnitPetrol = useMemo(() => {
    const m: Record<string, number> = {}
    for (const r of vehRows) {
      if (!r.is_active || normalizeFuelType(r.fuel_type) !== 'petrol') continue
      m[r.unit_id] = (m[r.unit_id] ?? 0) + Number(r.tank_capacity || 0)
    }
    return m
  }, [vehRows])
  const capacityFor = (id: string) =>
    byUnitMode ? (capacityByUnit[id] ?? 0) : (capacityByVehicle[id] ?? 0)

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
          capacity: capacityByUnit[f.id] ?? 0,
          capacityDiesel: capacityByUnitDiesel[f.id] ?? 0,
          capacityPetrol: capacityByUnitPetrol[f.id] ?? 0,
        }))
      : vehRows
          .filter((r) => r.is_active)
          .map((r) => {
            const kind = normalizeFuelType(r.fuel_type)
            const cap = Number(r.tank_capacity || 0)
            return {
              id: r.vehicle_id,
              label: r.plate,
              sub: r.brand,
              info: leftByVehicle[r.vehicle_id] ?? EMPTY_INFO,
              used: usedFor(r.vehicle_id),
              capacity: cap,
              capacityDiesel: kind === 'diesel' ? cap : 0,
              capacityPetrol: kind === 'petrol' ? cap : 0,
            }
          })
    return items.sort(
      (a, b) => Math.max(b.info.diesel, b.info.petrol) - Math.max(a.info.diesel, a.info.petrol)
    )
  }, [byUnitMode, fleet, vehRows, leftByUnit, leftByVehicle, capacityByUnit, capacityByUnitDiesel, capacityByUnitPetrol, partById]), [byUnitMode, fleet, vehRows, leftByUnit, leftByVehicle, capacityByUnit, partById])

  const aDieselUsed = useCountUp(fuelSplit.diesel.used)
  const aPetrolUsed = useCountUp(fuelSplit.petrol.used)
  const aDieselLeft = useCountUp(totalDiesel)
  const aPetrolLeft = useCountUp(totalPetrol)
  const aActiveVehicles = useCountUp(activeVehicles, 500)

  const totalUsed = fuelSplit.diesel.used + fuelSplit.petrol.used
  const totalFilled = fuelSplit.diesel.filled + fuelSplit.petrol.filled
  const totalLeft = totalDiesel + totalPetrol

  const dieselSharePct = totalUsed > 0 ? (fuelSplit.diesel.used / totalUsed) * 100 : 0
  const petrolSharePct = totalUsed > 0 ? (fuelSplit.petrol.used / totalUsed) * 100 : 0
  const tankPctDiesel = capacityByKind.diesel > 0 ? (totalDiesel / capacityByKind.diesel) * 100 : 0
  const tankPctPetrol = capacityByKind.petrol > 0 ? (totalPetrol / capacityByKind.petrol) * 100 : 0

  const avgConsumption = activeVehicles > 0 ? totalUsed / activeVehicles : 0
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
              <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-500">
                <Building2 size={14} className="shrink-0" />
                {scopeName}
              </span>
              <span className="stats-chip">
                <CalendarRange size={13} className="shrink-0" />
                {rangeLabel}
              </span>
              {!global && accessibleUnitIds.length > 1 && (
                <span className="text-[11px] text-gray-400">с учётом дополнительных доступов</span>
              )}
            </div>
          </div>
        </div>
        {showUnitSelect && (
          <div className="relative w-full sm:w-64">
            <Building2
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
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
          badge={periodLabel(gran)}
          delay={0}
          ring={
            <DualRing
              prefix="kpi-usage"
              a={{ pct: dieselSharePct, cap: 'ДТ' }}
              b={{ pct: petrolSharePct, cap: 'Бенз' }}
            />
          }
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <TrendBadge delta={usedDelta} goodWhenDown />
              <span className="text-[10px] font-semibold text-gray-500">
                в среднем <b className="text-gray-700 dark:text-gray-300">{num(avgConsumption)} л/ед.</b>
              </span>
            </div>
          }
        >
          <div className="space-y-1.5">
            <KpiFuelRow label="ДТ" value={aDieselUsed} color={DIESEL_COLOR} />
            <KpiFuelRow label="Бензин" value={aPetrolUsed} color={PETROL_COLOR} />
          </div>
        </KpiCard>

        <KpiCard
          key={`заправлено-${gran}-${unit}-${from.toISOString()}`}
          title="Заправлено"
          icon={<Droplets size={18} />}
          accent={FILLED_COLOR}
          badge={periodLabel(gran)}
          delay={70}
          footer={<TrendBadge delta={filledDelta} />}
        >
          <div className="space-y-2.5">
            <CompareBar label="ДТ" filled={fuelSplit.diesel.filled} used={fuelSplit.diesel.used} dotColor={DIESEL_COLOR} />
            <CompareBar label="Бензин" filled={fuelSplit.petrol.filled} used={fuelSplit.petrol.used} dotColor={PETROL_COLOR} />
          </div>
        </KpiCard>

        <KpiCard
          key={`остаток-${gran}-${unit}-${from.toISOString()}`}
          title="Остаток в баках"
          icon={<Gauge size={18} />}
          accent={DIESEL_COLOR}
          badge="сейчас"
          delay={140}
          ring={
            <DualRing
              prefix="kpi-tank"
              a={{ pct: tankPctDiesel, cap: 'ДТ' }}
              b={{ pct: tankPctPetrol, cap: 'Бенз' }}
            />
          }
          footer={
            <>
              <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-gray-500">
                <span>Объём баков</span>
                <b className="font-bold text-gray-700">{num(totalCapacity)} л</b>
              </div>
              <MiniBar value={totalLeft} max={Math.max(totalCapacity, 1)} color={DIESEL_COLOR} />
            </>
          }
        >
          <div className="space-y-1.5">
            <KpiFuelRow label="ДТ" value={aDieselLeft} color={DIESEL_COLOR} />
            <KpiFuelRow label="Бензин" value={aPetrolLeft} color={PETROL_COLOR} />
          </div>
        </KpiCard>

        <KpiCard
          key={`эксплуатация-${gran}-${unit}-${from.toISOString()}`}
          title="В эксплуатации"
          icon={<CheckCircle size={18} />}
          accent={ACTIVE_COLOR}
          badge="парк"
          delay={210}
          ring={
            <Ring
              value={activePct}
              label="парка"
              color={ACTIVE_COLOR}
              color2="#84cc16"
              gradientId="kpi-active"
            />
          }
          footer={
            <>
              <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-gray-500">
                <span>Подразделений: {fleet.length}</span>
                <b className="font-bold text-gray-700">
                  {activeVehicles} из {vehRows.length} ед.
                </b>
              </div>
              <MiniBar value={activeVehicles} max={Math.max(vehRows.length, 1)} color={ACTIVE_COLOR} />
            </>
          }
        >
          <div className="flex items-baseline gap-1.5">
            <span className="text-[30px] font-extrabold leading-none tabular-nums text-gray-800">
              {Math.round(aActiveVehicles)}
            </span>
            <span className="text-[10px] font-semibold text-gray-400">ед. техники</span>
          </div>
          <div className="mt-1 text-[10px] font-medium text-gray-400">
            {vehRows.length > 0 ? `${Math.round(activePct)}% от парка` : 'нет данных о парке'}
          </div>
        </KpiCard>
      </div>

      {/* График + оперативная информация */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-5">
        <div className="card min-w-0 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="stats-icon" style={{ color: '#0ea5e9', background: '#0ea5e918' }}>
                <BarChart3 size={18} />
              </span>
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold leading-tight">Динамика расхода и заправок</h2>
                <p className="mt-0.5 text-[11px] text-gray-400">Сравнение по выбранному периоду</p>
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
                        : 'text-gray-500 hover:text-gray-700 dark:hover:text-slate-200'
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
                        : 'text-gray-500 hover:text-gray-700 dark:hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] font-semibold text-gray-500">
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
                  <i className="h-2.5 w-2.5 rounded-sm" style={{ background: USED_COLOR }} /> Бензин расход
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
                <BarChart3 className="mx-auto mb-2 text-gray-300" size={28} />
                <p className="text-sm text-gray-400">Нет данных за выбранный период</p>
              </div>
            </div>
          ) : (
            <div className="chart-fade mt-4" key={`${gran}-${chartFuel}-${series.length}`}>
              <div className="flex min-w-0 gap-2">
                <div className="flex h-64 w-9 shrink-0 flex-col justify-between pb-0 pt-5 text-right text-[9px] font-semibold tabular-nums text-gray-400">
                  {chartTicks.map((t) => (
                    <span key={t.top} className="leading-none">
                      {num(Math.round(t.value))}
                    </span>
                  ))}
                </div>
                <div className="stats-scroll min-w-0 flex-1 overflow-x-auto pb-1">
                  <div style={{ minWidth: Math.max(series.length * 52, 300) }}>
                    <div className="relative h-64 pt-5">
                      <div className="absolute inset-x-0 bottom-0 top-5">
                        {chartTicks.map((t) => (
                          <div
                            key={t.top}
                            className="absolute inset-x-0 border-t border-dashed border-gray-100 dark:border-[#332c29]"
                            style={{ top: `${t.top}%` }}
                          />
                        ))}
                        <div className="absolute inset-0 flex items-end gap-2">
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
                            return (
                              <div
                                key={r.bucket}
                                className="flex h-full min-w-[44px] flex-1 items-end justify-center gap-0.5 animate-growUp"
                                style={{ animationDelay: `${idx * 25}ms` }}
                              >
                                {bars.map((b, i) => {
                                  const showLabel = b.v > 0 && series.length <= 14
                                  return (
                                    <div
                                      key={i}
                                      className="flex h-full max-w-[24px] flex-1 flex-col items-center justify-end"
                                    >
                                      {showLabel && (
                                        <span className="mb-0.5 text-[9px] font-bold tabular-nums text-gray-600 dark:text-gray-300">
                                          {num(Math.round(b.v))}
                                        </span>
                                      )}
                                      <div
                                        className="w-full rounded-t-[4px] transition-all duration-200 hover:brightness-110"
                                        style={{
                                          height: `${(b.v / maxBar) * 100}%`,
                                          minHeight: b.v > 0 ? 4 : 0,
                                          background: b.c,
                                          boxShadow: 'inset 0 1px 0 rgba(255,255,255,.25)',
                                        }}
                                        title={`${b.name}: ${num(b.v)} л`}
                                      />
                                    </div>
                                  )
                                })}
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    </div>
                    <div className="flex gap-2 pl-0">
                      {series.map((r) => (
                        <div
                          key={r.bucket}
                          className="min-w-[44px] flex-1 pt-1.5 text-center text-[11px] font-semibold text-gray-500"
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
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Дизель за период</span>
                <Fuel size={14} style={{ color: DIESEL_COLOR }} />
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <div>
                  <div className="text-[10px] font-medium text-gray-400">Расход</div>
                  <div className="text-base font-extrabold tabular-nums" style={{ color: DIESEL_COLOR }}>
                    {num(fuelSplit.diesel.used)} л
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium text-gray-400">Заправлено</div>
                  <div className="text-base font-extrabold tabular-nums" style={{ color: FILLED_COLOR }}>
                    {num(fuelSplit.diesel.filled)} л
                  </div>
                </div>
              </div>
            </div>
            <div className="stats-period-card stats-period-card--petrol">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Бензин за период</span>
                <Droplets size={14} style={{ color: PETROL_COLOR }} />
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <div>
                  <div className="text-[10px] font-medium text-gray-400">Расход</div>
                  <div className="text-base font-extrabold tabular-nums" style={{ color: PETROL_COLOR }}>
                    {num(fuelSplit.petrol.used)} л
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium text-gray-400">Заправлено</div>
                  <div className="text-base font-extrabold tabular-nums" style={{ color: FILLED_COLOR }}>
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
              <p className="mt-0.5 text-[11px] text-gray-400">
                Остатки по {byUnitMode ? 'подразделениям' : 'машинам'} · {balanceItems.length}
              </p>
            </div>
          </div>

          <div className="stats-scroll mt-3 max-h-[25rem] flex-1 overflow-y-auto pr-1">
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
            {!loading && balanceItems.length === 0 && <p className="py-4 text-sm text-gray-400">Нет данных</p>}
            {balanceItems.map((b, idx) => {
              const total = b.info.diesel + b.info.petrol
              const pct = b.capacity > 0 ? fillOf(total, b.capacity) : null
              const low = pct !== null && pct < 15
              const dieselPct = b.capacityDiesel > 0 ? fillOf(b.info.diesel, b.capacityDiesel) : null
              const petrolPct = b.capacityPetrol > 0 ? fillOf(b.info.petrol, b.capacityPetrol) : null

              return (
                <div
                  key={b.id}
                  className="stats-op-row animate-slideUp"
                  style={{ animationDelay: `${idx * 30}ms` }}
                >
                  <span
                    className="stats-icon-sm shrink-0"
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
                    <div className="truncate text-[11px] text-gray-400">{b.sub}</div>
                  </div>

                  {/* ДТ — остаток крупно */}
                  <div className="flex shrink-0 flex-col items-end gap-0.5 min-w-[80px]">
                    <div className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-gray-400">
                      <i className="h-1.5 w-1.5 rounded-full" style={{ background: DIESEL_COLOR }} />
                      ДТ
                    </div>
                    <div
                      className="text-2xl font-extrabold leading-none tabular-nums"
                      style={{ color: DIESEL_COLOR }}
                      title={`Остаток ДТ: ${num(b.info.diesel)} л`}
                    >
                      {num(b.info.diesel)}
                      <span className="ml-0.5 text-[10px] font-semibold text-gray-400">л</span>
                    </div>
                    {dieselPct !== null && (
                      <div className="flex items-center gap-1.5 w-full">
                        <div className="flex-1 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-[#332c29]">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${dieselPct}%`,
                              background: dieselPct < 15 ? '#f59e0b' : DIESEL_COLOR,
                            }}
                          />
                        </div>
                        <span className="text-[9px] font-bold tabular-nums text-gray-500">
                          {Math.round(dieselPct)}%
                        </span>
                      </div>
                    )}
                    <div className="text-[10px] text-gray-400 tabular-nums">
                      расход {num(b.used.diesel)} л
                    </div>
                  </div>

                  {/* Бензин — остаток крупно */}
                  <div className="flex shrink-0 flex-col items-end gap-0.5 min-w-[80px]">
                    <div className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-gray-400">
                      <i className="h-1.5 w-1.5 rounded-full" style={{ background: PETROL_COLOR }} />
                      Бензин
                    </div>
                    <div
                      className="text-2xl font-extrabold leading-none tabular-nums"
                      style={{ color: PETROL_COLOR }}
                      title={`Остаток бензина: ${num(b.info.petrol)} л`}
                    >
                      {num(b.info.petrol)}
                      <span className="ml-0.5 text-[10px] font-semibold text-gray-400">л</span>
                    </div>
                    {petrolPct !== null && (
                      <div className="flex items-center gap-1.5 w-full">
                        <div className="flex-1 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-[#332c29]">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${petrolPct}%`,
                              background: petrolPct < 15 ? '#f59e0b' : PETROL_COLOR,
                            }}
                          />
                        </div>
                        <span className="text-[9px] font-bold tabular-nums text-gray-500">
                          {Math.round(petrolPct)}%
                        </span>
                      </div>
                    )}
                    <div className="text-[10px] text-gray-400 tabular-nums">
                      расход {num(b.used.petrol)} л
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="mt-3 rounded-xl border border-gray-100 bg-stone-50/80 p-3 dark:border-[#332c29] dark:bg-[#241f1c]">
            <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
              Расход за период
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-gray-100 bg-white/80 p-2.5 dark:border-[#3a322d] dark:bg-[#2a2421]">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-gray-500">
                  <i className="h-1.5 w-1.5 rounded-full" style={{ background: DIESEL_COLOR }} />
                  ДТ
                </div>
                <div className="mt-0.5 text-xl font-extrabold leading-tight tabular-nums" style={{ color: DIESEL_COLOR }}>
                  {num(aDieselUsed)}
                  <span className="ml-0.5 text-[10px] font-semibold text-gray-400">л</span>
                </div>
                <div className="mt-0.5 text-[9px] font-semibold text-gray-400">
                  остаток {num(aDieselLeft)} л
                </div>
              </div>
              <div className="rounded-lg border border-gray-100 bg-white/80 p-2.5 dark:border-[#3a322d] dark:bg-[#2a2421]">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-gray-500">
                  <i className="h-1.5 w-1.5 rounded-full" style={{ background: PETROL_COLOR }} />
                  Бензин
                </div>
                <div className="mt-0.5 text-xl font-extrabold leading-tight tabular-nums" style={{ color: PETROL_COLOR }}>
                  {num(aPetrolUsed)}
                  <span className="ml-0.5 text-[10px] font-semibold text-gray-400">л</span>
                </div>
                <div className="mt-0.5 text-[9px] font-semibold text-gray-400">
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
              <p className="mt-0.5 text-[11px] text-gray-400">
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
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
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
                  className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-[#332c29]"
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
            <Search className="mx-auto mb-2 text-gray-300" size={24} />
            <p className="text-sm text-gray-400">{search ? 'Ничего не найдено' : 'Нет данных за период'}</p>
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
                const capacity = capacityFor(p.id)
                const pct = capacity > 0 ? fillOf(info.diesel + info.petrol, capacity) : null
                return (
                  <div
                    key={p.id}
                    className="rounded-xl border border-gray-100 p-3 space-y-2.5 animate-slideUp"
                    style={{ animationDelay: `${idx * 30}ms` }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-base font-bold">{p.label}</div>
                        {p.sublabel && <div className="truncate text-xs text-gray-400">{p.sublabel}</div>}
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
                        <div className="mb-1 text-[11px] font-bold uppercase text-gray-400">Расход</div>
                        <FuelCellLarge diesel={p.diesel_used} petrol={p.petrol_used} />
                      </div>
                      <div>
                        <div className="mb-1 text-[11px] font-bold uppercase text-gray-400">Заправка</div>
                        <FuelCellLarge diesel={p.diesel_filled} petrol={p.petrol_filled} />
                      </div>
                      <div>
                        <div className="mb-1 text-[11px] font-bold uppercase text-gray-400">Остаток</div>
                        <FuelCellLarge diesel={info.diesel} petrol={info.petrol} />
                      </div>
                    </div>
                    {pct !== null && (
                      <div className="border-t border-gray-100 pt-2">
                        <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-semibold text-gray-400">
                          <span>Заполнение баков</span>
                          <span>{Math.round(pct)}%</span>
                        </div>
                        <MiniBar
                          value={info.diesel + info.petrol}
                          max={Math.max(capacity, 1)}
                          color={pct < 15 ? PETROL_COLOR : FILLED_COLOR}
                        />
                      </div>
                    )}
                  </div>
                )
              })}

              <div className="space-y-2 rounded-xl border-2 border-gray-200 bg-stone-50 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-base font-extrabold text-gray-800">Итого:</span>
                  <span className="stats-mini-badge">в экспл.: {activeVehicles}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div>
                    <div className="mb-1 text-[11px] font-bold uppercase text-gray-500">Расход</div>
                    <FuelCellLarge diesel={fuelSplit.diesel.used} petrol={fuelSplit.petrol.used} />
                  </div>
                  <div>
                    <div className="mb-1 text-[11px] font-bold uppercase text-gray-500">Заправка</div>
                    <FuelCellLarge diesel={fuelSplit.diesel.filled} petrol={fuelSplit.petrol.filled} />
                  </div>
                  <div>
                    <div className="mb-1 text-[11px] font-bold uppercase text-gray-500">Остаток</div>
                    <FuelCellLarge diesel={totalDiesel} petrol={totalPetrol} />
                  </div>
                </div>
              </div>
            </div>

            {/* Десктопная таблица */}
            <div className="mt-4 hidden md:block overflow-x-auto">
              <style>{`
                @keyframes statsRowIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
                .stats-row-in { animation: statsRowIn .4s cubic-bezier(.22,1,.36,1) both; }
                .group-header { background: #f3f4f6; font-weight: 700; text-transform: uppercase; font-size: 0.65rem; letter-spacing: 0.08em; color: #6b7280; }
                .sub-header-dt { background: #eff6ff; color: #1d4ed8; font-weight: 700; font-size: 0.7rem; }
                .sub-header-petrol { background: #fffbeb; color: #b45309; font-weight: 700; font-size: 0.7rem; }
                .val-dt { color: #1d4ed8; font-weight: 700; }
                .val-petrol { color: #d97706; font-weight: 700; }
                .border-group { border-right: 2px solid #9ca3af !important; }
                @media (prefers-color-scheme: dark) {
                  .group-header { background: #2a2421; color: #b3a49e; }
                  .sub-header-dt { background: #1e3a5f; color: #7dd3fc; }
                  .sub-header-petrol { background: #3a2a12; color: #fcd34d; }
                  .val-dt { color: #7dd3fc; }
                  .val-petrol { color: #fcd34d; }
                  .border-group { border-right-color: #6b7280 !important; }
                }
              `}</style>
              <table className="table-bordered table-hoverable w-full text-sm">
                <thead>
                  <tr>
                    <th className="group-header text-left align-middle border-group" rowSpan={2} style={{ width: '28%' }}>
                      <button className="flex items-center gap-1 hover:opacity-70" onClick={() => toggleSort('label')}>
                        Машина {sortIcon('label')}
                      </button>
                    </th>
                    <th className="group-header text-center border-group" colSpan={2}>Расход, л</th>
                    <th className="group-header text-center border-group" colSpan={2}>Заправка, л</th>
                    <th className="group-header text-center border-group" colSpan={2}>Остаток, л</th>
                    <th className="group-header text-center border-group" rowSpan={2} style={{ width: '10%' }}>Баки</th>
                    <th className="group-header text-center" rowSpan={2} style={{ width: '5%' }}>Ед.</th>
                  </tr>
                  <tr>
                    <th className="sub-header-dt text-center border-group">
                      <button className="flex items-center justify-center gap-1 hover:opacity-70" onClick={() => toggleSort('diesel_used')}>
                        ДТ {sortIcon('diesel_used')}
                      </button>
                    </th>
                    <th className="sub-header-petrol text-center border-group">
                      <button className="flex items-center justify-center gap-1 hover:opacity-70" onClick={() => toggleSort('petrol_used')}>
                        Бенз {sortIcon('petrol_used')}
                      </button>
                    </th>
                    <th className="sub-header-dt text-center border-group">
                      <button className="flex items-center justify-center gap-1 hover:opacity-70" onClick={() => toggleSort('diesel_filled')}>
                        ДТ {sortIcon('diesel_filled')}
                      </button>
                    </th>
                    <th className="sub-header-petrol text-center border-group">
                      <button className="flex items-center justify-center gap-1 hover:opacity-70" onClick={() => toggleSort('petrol_filled')}>
                        Бенз {sortIcon('petrol_filled')}
                      </button>
                    </th>
                    <th className="sub-header-dt text-center border-group">
                      <button className="flex items-center justify-center gap-1 hover:opacity-70" onClick={() => toggleSort('diesel_left')}>
                        ДТ {sortIcon('diesel_left')}
                      </button>
                    </th>
                    <th className="sub-header-petrol text-center border-group">
                      <button className="flex items-center justify-center gap-1 hover:opacity-70" onClick={() => toggleSort('petrol_left')}>
                        Бенз {sortIcon('petrol_left')}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedParts.map((p, idx) => {
                    const info = infoFor(p)
                    const activeCount = byUnitMode ? (fleetById[p.id]?.active ?? 0) : 1
                    const capacity = capacityFor(p.id)
                    const pct = capacity > 0 ? fillOf(info.diesel + info.petrol, capacity) : null
                    const zebra = idx % 2 === 1 ? 'zebra-row' : ''
                    return (
                      <tr
                        key={p.id}
                        className={`stats-row-in ${zebra}`}
                        style={{ animationDelay: `${idx * 25}ms` }}
                      >
                        <td className="text-left border-group">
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
                          {p.sublabel && <span className="block truncate text-xs text-gray-400">{p.sublabel}</span>}
                        </td>
                        <td className="text-center val-dt tabular-nums border-group">
                          {p.diesel_used > 0 ? num(p.diesel_used) : '—'}
                        </td>
                        <td className="text-center val-petrol tabular-nums border-group">
                          {p.petrol_used > 0 ? num(p.petrol_used) : '—'}
                        </td>
                        <td className="text-center val-dt tabular-nums border-group">
                          {p.diesel_filled > 0 ? num(p.diesel_filled) : '—'}
                        </td>
                        <td className="text-center val-petrol tabular-nums border-group">
                          {p.petrol_filled > 0 ? num(p.petrol_filled) : '—'}
                        </td>
                        <td className="text-center val-dt tabular-nums border-group">
                          {info.diesel > 0 ? num(info.diesel) : '—'}
                        </td>
                        <td className="text-center val-petrol tabular-nums border-group">
                          {info.petrol > 0 ? num(info.petrol) : '—'}
                        </td>
                        <td className="text-center border-group">
                          {pct !== null ? (
                            <div className="flex items-center justify-center gap-2">
                              <div className="h-1.5 w-16 overflow-hidden rounded-full bg-gray-100 dark:bg-[#332c29]">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${pct}%`,
                                    background: pct < 15 ? '#f59e0b' : '#10b981',
                                  }}
                                />
                              </div>
                              <span className="text-xs font-bold tabular-nums text-gray-600 dark:text-[#b3a49e]">
                                {Math.round(pct)}%
                              </span>
                            </div>
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                        <td className="text-center tabular-nums font-extrabold text-gray-700 dark:text-[#ded2cc]">
                          {activeCount}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-stone-100 dark:bg-[#2a2421] font-extrabold">
                    <td className="text-left text-base border-group">Итого:</td>
                    <td className="text-center val-dt tabular-nums border-group">
                      {fuelSplit.diesel.used > 0 ? num(fuelSplit.diesel.used) : '—'}
                    </td>
                    <td className="text-center val-petrol tabular-nums border-group">
                      {fuelSplit.petrol.used > 0 ? num(fuelSplit.petrol.used) : '—'}
                    </td>
                    <td className="text-center val-dt tabular-nums border-group">
                      {fuelSplit.diesel.filled > 0 ? num(fuelSplit.diesel.filled) : '—'}
                    </td>
                    <td className="text-center val-petrol tabular-nums border-group">
                      {fuelSplit.petrol.filled > 0 ? num(fuelSplit.petrol.filled) : '—'}
                    </td>
                    <td className="text-center val-dt tabular-nums border-group">
                      {totalDiesel > 0 ? num(totalDiesel) : '—'}
                    </td>
                    <td className="text-center val-petrol tabular-nums border-group">
                      {totalPetrol > 0 ? num(totalPetrol) : '—'}
                    </td>
                    <td className="text-center border-group">
                      {totalCapacity > 0 ? (
                        <div className="flex items-center justify-center gap-2">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-gray-100 dark:bg-[#332c29]">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${fillOf(totalLeft, totalCapacity)}%`,
                                background: fillOf(totalLeft, totalCapacity) < 15 ? '#f59e0b' : '#10b981',
                              }}
                            />
                          </div>
                          <span className="text-xs font-bold tabular-nums">
                            {Math.round(fillOf(totalLeft, totalCapacity))}%
                          </span>
                        </div>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </td>
                    <td className="text-center tabular-nums text-base">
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
