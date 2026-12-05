import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { format, parseISO, subDays, subWeeks, subYears, startOfYear } from 'date-fns'
import { ru } from 'date-fns/locale'
import { Fuel, Droplets, Gauge, TrendingUp, TrendingDown, AlertTriangle, CheckCircle, Search, ArrowUpDown, Building2, Car } from 'lucide-react'
import toast from 'react-hot-toast'

type Gran = 'day' | 'week' | 'month' | 'year'
type Row = { bucket: string; filled: number; used: number; trips: number }
type Part = { id: string; label: string; sublabel: string | null; filled: number; used: number; trips: number }
type LeftInfo = { left: number; cap: number; capLeft?: number; diesel: number; petrol: number }
type VehRow = { vehicle_id: string; unit_id: string; unit_name: string; plate: string; brand: string; fuel_type: string | null; tank_capacity: number | null; is_active: boolean; fuel_left: number }
type FleetRow = { id: string; name: string; total: number; active: number }
const EMPTY_INFO: LeftInfo = { left: 0, cap: 0, capLeft: 0, diesel: 0, petrol: 0 }

function FuelSplit({ a, b }: { a: number; b: number }) {
  return (
    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-xs font-semibold">
      <span className="flex items-center gap-1"><i className="w-2 h-2 rounded-full" style={{ background: '#3b82f6' }} />Дизель {num(a)} л</span>
      <span className="flex items-center gap-1"><i className="w-2 h-2 rounded-full" style={{ background: '#f59e0b' }} />Бензин {num(b)} л</span>
    </div>
  )
}

function FleetList({ rows, mode }: { rows: FleetRow[]; mode: 'total' | 'active' }) {
  if (rows.length < 2) return null
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer font-semibold text-[#8a1c2b]">По подразделениям</summary>
      <ul className="mt-1.5 space-y-1 max-h-40 overflow-auto">
        {rows.map((r) => (
          <li key={r.id} className="flex justify-between gap-2">
            <span className="truncate text-gray-600">{r.name.replace(' по охране', '')}</span>
            <b>{mode === 'total' ? r.total : `${r.active} из ${r.total}`}</b>
          </li>
        ))}
      </ul>
    </details>
  )
}

const USED = '#e5484d'
const FILLED = '#1fa38a'
const DIESEL = '#3b82f6'
const PETROL = '#f59e0b'
const num = (v: number) => Number(v).toLocaleString('ru-RU', { maximumFractionDigits: 1 })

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

function fillColor(pct: number) {
  if (pct < 0.2) return USED
  if (pct < 0.5) return PETROL
  return FILLED
}

function normalizeFuelType(ft: string | null): 'diesel' | 'petrol' {
  if (!ft) return 'diesel'
  const u = ft.toUpperCase()
  return u.includes('ДТ') || u.includes('ДИЗ') ? 'diesel' : 'petrol'
}

function useCountUp(target: number, duration = 800) {
  const [value, setValue] = useState(0)
  useEffect(() => {
    const startTime = Date.now()
    let raf = 0
    const step = () => {
      const p = Math.min((Date.now() - startTime) / duration, 1)
      setValue(target * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, duration])
  return value
}

type SortKey = 'label' | 'used' | 'filled' | 'left'
type SortDir = 'asc' | 'desc'

// v2.1 - fixed p_unit_ids array for multi-unit access
export default function StatsPage() {
  const { profile, accessibleUnitIds } = useAuth()
  const global = profile?.role === 'admin' || profile?.role === 'upo_chief'
  const [gran, setGran] = useState<Gran>('month')
  const [unit, setUnit] = useState('')
  const [units, setUnits] = useState<{ id: string; name: string }[]>([])
  const [series, setSeries] = useState<Row[]>([])
  const [parts, setParts] = useState<Part[]>([])
  const [loading, setLoading] = useState(true)

  const [leftByVehicle, setLeftByVehicle] = useState<Record<string, LeftInfo>>({})
  const [leftByUnit, setLeftByUnit] = useState<Record<string, LeftInfo>>({})
  const [totalLeft, setTotalLeft] = useState(0)
  const [totalCap, setTotalCap] = useState(0)
  const [totalDiesel, setTotalDiesel] = useState(0)
  const [totalPetrol, setTotalPetrol] = useState(0)
  const [totalVehicles, setTotalVehicles] = useState(0)
  const [activeVehicles, setActiveVehicles] = useState(0)
  const [capCount, setCapCount] = useState(0)
  const [totalCapLeft, setTotalCapLeft] = useState(0)
  const [fleet, setFleet] = useState<FleetRow[]>([])
  const [vehRows, setVehRows] = useState<VehRow[]>([])
  const [fuelSplit, setFuelSplit] = useState({ diesel: { filled: 0, used: 0 }, petrol: { filled: 0, used: 0 } })

  const [sortKey, setSortKey] = useState<SortKey>('used')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [search, setSearch] = useState('')

  const [from, to] = useMemo(() => range(gran), [gran])

  // ЕДИНЫЙ массив для всех RPC
  const scopeUnitIds = useMemo<string[] | null>(() => {
    if (global) return unit ? [unit] : null
    return accessibleUnitIds.length > 0 ? accessibleUnitIds : []
  }, [global, unit, accessibleUnitIds])

  const byUnitMode = scopeUnitIds === null || scopeUnitIds.length > 1

  useEffect(() => {
    if (global) {
      supabase.from('units').select('id, name').eq('is_active', true).order('name')
        .then(({ data }) => setUnits(data ?? []))
    }
  }, [global])

  useEffect(() => {
    if (scopeUnitIds && scopeUnitIds.length === 0) {
      setSeries([]); setParts([]); setLeftByVehicle({}); setLeftByUnit({})
      setTotalLeft(0); setTotalCap(0); setTotalDiesel(0); setTotalPetrol(0)
      setTotalVehicles(0); setActiveVehicles(0)
      setFleet([]); setVehRows([]); setCapCount(0); setTotalCapLeft(0)
      return
    }
    let alive = true
    setLoading(true)
    const pf = format(from, 'yyyy-MM-dd')
    const pt = format(to, 'yyyy-MM-dd')

    Promise.all([
      supabase.rpc('fuel_stats_summary', { p_unit_ids: scopeUnitIds }),
      supabase.rpc('fuel_stats_series', { p_gran: gran, p_from: pf, p_to: pt, p_unit_ids: scopeUnitIds }),
      supabase.rpc('fuel_stats_breakdown', { p_from: pf, p_to: pt, p_unit_ids: scopeUnitIds }),
      supabase.rpc('fuel_stats_vehicles', { p_unit_ids: scopeUnitIds }),
      supabase.rpc('fuel_stats_by_fuel', { p_from: pf, p_to: pt, p_unit_ids: scopeUnitIds }),
    ]).then(([a, b, c, d, e]) => {
      if (!alive) return
      const err = a.error || b.error || c.error || d?.error || e?.error
      if (err) toast.error(err.message)
      setSeries((b.data as Row[]) ?? [])
      setParts((c.data as Part[]) ?? [])

      const rows = ((d?.data as VehRow[]) ?? [])
      const byV: Record<string, LeftInfo> = {}
      const byU: Record<string, LeftInfo> = {}
      const fl: Record<string, FleetRow> = {}
      let tl = 0, tc = 0, tcl = 0, td = 0, tp = 0, av = 0, cc = 0
      rows.forEach((r) => {
        const left = Number(r.fuel_left || 0)
        const cap = Number(r.tank_capacity || 0)
        const kind = normalizeFuelType(r.fuel_type)
        const f = fl[r.unit_id] ?? (fl[r.unit_id] = { id: r.unit_id, name: r.unit_name, total: 0, active: 0 })
        f.total++
        if (!r.is_active) return
        f.active++; av++
        const capLeft = cap > 0 ? left : 0
        byV[r.vehicle_id] = { left, cap, capLeft, diesel: kind === 'diesel' ? left : 0, petrol: kind === 'petrol' ? left : 0 }
        const cur = byU[r.unit_id] ?? EMPTY_INFO
        byU[r.unit_id] = {
          left: cur.left + left, cap: cur.cap + cap, capLeft: (cur.capLeft ?? 0) + capLeft,
          diesel: cur.diesel + (kind === 'diesel' ? left : 0), petrol: cur.petrol + (kind === 'petrol' ? left : 0),
        }
        tl += left; tc += cap; tcl += capLeft; if (cap > 0) cc++
        if (kind === 'diesel') td += left; else tp += left
      })
      setLeftByVehicle(byV); setLeftByUnit(byU); setVehRows(rows)
      setFleet(Object.values(fl).sort((x, y) => x.name.localeCompare(y.name)))
      setTotalLeft(tl); setTotalCap(tc); setTotalCapLeft(tcl); setCapCount(cc)
      setTotalDiesel(td); setTotalPetrol(tp); setTotalVehicles(rows.length); setActiveVehicles(av)
      const bf = ((e?.data as { kind: string; filled: number; used: number }[]) ?? [])
      const pick = (k: string) => { const x = bf.find((r) => r.kind === k); return { filled: Number(x?.filled ?? 0), used: Number(x?.used ?? 0) } }
      setFuelSplit({ diesel: pick('diesel'), petrol: pick('petrol') })
      setLoading(false)
    })
    return () => { alive = false }
  }, [gran, scopeUnitIds, from, to])

  const maxBar = Math.max(1, ...series.map((r) => Math.max(r.used, r.filled)))
  const totalUsed = series.reduce((s, r) => s + Number(r.used), 0)
  const totalFilled = series.reduce((s, r) => s + Number(r.filled), 0)
  const totalPct = totalCap > 0 ? totalCapLeft / totalCap : 0

  const scopeName = global
    ? (units.find((x) => x.id === unit)?.name ?? 'Все подразделения')
    : (profile?.unit?.name ?? 'Моё подразделение')

  const infoFor = (p: Part): LeftInfo =>
    byUnitMode ? (leftByUnit[p.id] ?? { left: 0, cap: 0, diesel: 0, petrol: 0 })
               : (leftByVehicle[p.id] ?? { left: 0, cap: 0, diesel: 0, petrol: 0 })

  const sortedParts = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = parts
    if (q) list = list.filter((p) => p.label.toLowerCase().includes(q) || (p.sublabel || '').toLowerCase().includes(q))
    const arr = [...list]
    arr.sort((a, b) => {
      let av: number | string, bv: number | string
      if (sortKey === 'label') { av = a.label; bv = b.label }
      else if (sortKey === 'used') { av = a.used; bv = b.used }
      else if (sortKey === 'filled') { av = a.filled; bv = b.filled }
      else { av = infoFor(a).left; bv = infoFor(b).left }
      const cmp = typeof av === 'string' ? av.localeCompare(String(bv)) : Number(av) - Number(bv)
      return sortDir === 'asc' ? cmp : -cmp
    })
    return arr
  }, [parts, search, sortKey, sortDir, byUnitMode, leftByVehicle, leftByUnit])

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortKey(k); setSortDir(k === 'label' ? 'asc' : 'desc') }
  }

  const balanceItems = useMemo(() => {
    const items = byUnitMode
      ? fleet.map((f) => ({ id: f.id, label: f.name.replace(' по охране', ''), sub: `${f.active} из ${f.total} маш.`, info: leftByUnit[f.id] ?? EMPTY_INFO }))
      : vehRows.filter((r) => r.is_active).map((r) => ({ id: r.vehicle_id, label: r.plate, sub: r.brand, info: leftByVehicle[r.vehicle_id] ?? EMPTY_INFO }))
    return items.sort((a, b) => b.info.left - a.info.left)
  }, [byUnitMode, fleet, vehRows, leftByUnit, leftByVehicle])

  const aLeft = useCountUp(totalLeft)
  const aUsed = useCountUp(totalUsed)
  const aFilled = useCountUp(totalFilled)

  return (
    <div className="space-y-5 animate-fadeIn">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Расход и заправка топлива</h1>
          <p className="text-gray-500 mt-1 flex items-center gap-1.5"><Building2 size={16} />{scopeName}</p>
          {!global && (
            <p className="text-xs text-gray-400 mt-1">Показаны данные ваших подразделений (включая дополнительные доступы).</p>
          )}
        </div>
        {global && (
          <select className="input sm:max-w-xs" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Подразделение">
            <option value="">Все подразделения</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="card !p-4 animate-slideUp" style={{ animationDelay: '0ms' }}>
          <div className="flex items-center gap-2 text-gray-500 text-sm font-semibold mb-2"><Fuel size={16} /> Расход</div>
          <div className="text-3xl font-extrabold" style={{ color: USED }}>{num(aUsed)} л</div>
          <div className="text-xs text-gray-400 mt-1 flex items-center gap-1"><TrendingDown size={12} /> за {TABS.find(t => t.id === gran)?.label.toLowerCase()}</div>
          <FuelSplit a={fuelSplit.diesel.used} b={fuelSplit.petrol.used} />
        </div>
        <div className="card !p-4 animate-slideUp" style={{ animationDelay: '100ms' }}>
          <div className="flex items-center gap-2 text-gray-500 text-sm font-semibold mb-2"><Droplets size={16} /> Заправлено</div>
          <div className="text-3xl font-extrabold" style={{ color: FILLED }}>{num(aFilled)} л</div>
          <div className="text-xs text-gray-400 mt-1 flex items-center gap-1"><TrendingUp size={12} /> за {TABS.find(t => t.id === gran)?.label.toLowerCase()}</div>
          <FuelSplit a={fuelSplit.diesel.filled} b={fuelSplit.petrol.filled} />
        </div>
        <div className="card !p-4 animate-slideUp" style={{ animationDelay: '200ms' }}>
          <div className="flex items-center gap-2 text-gray-500 text-sm font-semibold mb-2"><Gauge size={16} /> Остаток</div>
          <div className="text-3xl font-extrabold" style={{ color: '#2563eb' }}>{num(aLeft)} л</div>
          <div className="mt-2 h-2 rounded-full bg-stone-100 overflow-hidden">
            <div className="h-full rounded-full transition-all duration-1000" style={{ width: `${totalPct * 100}%`, background: fillColor(totalPct) }} />
          </div>
          <div className="text-xs text-gray-400 mt-1">
            {capCount > 0 ? `${Math.round(totalPct * 100)}% от ёмкости баков (указана у ${capCount} из ${activeVehicles} машин)` : 'ёмкость баков не указана'}
          </div>
          <FuelSplit a={totalDiesel} b={totalPetrol} />
        </div>
        <div className="card !p-4 animate-slideUp" style={{ animationDelay: '300ms' }}>
          <div className="flex items-center gap-2 text-gray-500 text-sm font-semibold mb-2"><Car size={16} /> Автомобили</div>
          <div className="text-3xl font-extrabold text-gray-800">{totalVehicles}</div>
          <div className="text-xs text-gray-400 mt-1">в парке</div>
          <FleetList rows={fleet} mode="total" />
        </div>
        <div className="card !p-4 animate-slideUp" style={{ animationDelay: '400ms' }}>
          <div className="flex items-center gap-2 text-gray-500 text-sm font-semibold mb-2"><CheckCircle size={16} /> В эксплуатации</div>
          <div className="text-3xl font-extrabold text-gray-800">{activeVehicles}</div>
          <div className="mt-2 h-2 rounded-full bg-stone-100 overflow-hidden">
            <div className="h-full rounded-full transition-all duration-1000" style={{ width: `${totalVehicles > 0 ? (activeVehicles / totalVehicles) * 100 : 0}%`, background: FILLED }} />
          </div>
          <div className="text-xs text-gray-400 mt-1">{totalVehicles > 0 ? Math.round((activeVehicles / totalVehicles) * 100) : 0}% парка</div>
          <FleetList rows={fleet} mode="active" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 card">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="font-extrabold text-lg flex items-center gap-2"><TrendingUp size={20} /> Динамика расхода и заправок</h2>
            <div className="grid grid-cols-4 gap-1 bg-stone-100 rounded-xl p-1">
              {TABS.map((t) => (
                <button key={t.id} onClick={() => setGran(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-bold transition ${gran === t.id ? 'bg-white shadow-soft text-[#8a1c2b]' : 'text-gray-500'}`}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          {loading ? (
            <div className="h-64 grid place-items-center text-gray-400">Загрузка…</div>
          ) : (
            <div className="overflow-x-auto">
              <div className="flex items-end gap-2 h-64 pt-6" style={{ minWidth: series.length * 48 }}>
                {series.map((r, idx) => (
                  <div key={r.bucket} className="flex-1 min-w-[40px] h-full flex flex-col justify-end animate-growUp" style={{ animationDelay: `${idx * 30}ms` }}>
                    <div className="flex items-end justify-center gap-1 flex-1">
                      {[{ v: r.used, c: USED }, { v: r.filled, c: FILLED }].map((b, i) => {
                        const showLabel = gran !== 'day' || (i === 0 && r.used >= r.filled) || (i === 1 && r.filled > r.used)
                        return (
                          <div key={i} className="flex-1 max-w-[18px] flex flex-col justify-end h-full items-center group relative">
                            {showLabel && b.v > 0 && <span className="text-[10px] font-bold text-gray-500 mb-0.5">{num(b.v)}</span>}
                            <div className="w-full rounded-t-md transition-all hover:opacity-80" style={{ height: `${(b.v / maxBar) * 82}%`, minHeight: b.v > 0 ? 3 : 0, background: b.c }} />
                            <div className="absolute bottom-full mb-2 hidden group-hover:block bg-gray-800 text-white text-xs rounded px-2 py-1 whitespace-nowrap z-10">
                              {i === 0 ? 'Расход' : 'Заправка'}: {num(b.v)} л
                            </div>
                          </div>
                        )
                      })}
                    </div>
                    <div className="text-center text-[11px] font-semibold text-gray-500 mt-1.5">{bucketLabel(r.bucket, gran)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap gap-x-8 gap-y-1 text-sm">
            <span>За период: израсходовано <b style={{ color: USED }}>{num(totalUsed)} л</b></span>
            <span>заправлено <b style={{ color: FILLED }}>{num(totalFilled)} л</b></span>
          </div>
        </div>

        <div className="card">
          <h2 className="font-extrabold text-lg mb-4 flex items-center gap-2"><AlertTriangle size={20} /> Оперативная информация</h2>
          <p className="text-xs text-gray-400 -mt-2 mb-3">Остаток в баках: {byUnitMode ? 'по подразделениям' : 'по машинам'}</p>
          <div className="max-h-[26rem] overflow-y-auto pr-1">
            {balanceItems.length === 0 && <p className="text-gray-400 text-sm">Нет данных</p>}
            {balanceItems.map((b) => {
              const pct = b.info.cap > 0 ? Math.min(1, (b.info.capLeft ?? b.info.left) / b.info.cap) : 0
              return (
                <div key={b.id} className="py-2.5 border-b border-gray-50 last:border-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-sm truncate">{b.label}</div>
                      <div className="text-xs text-gray-400 truncate">{b.sub}</div>
                    </div>
                    <div className="text-right whitespace-nowrap">
                      <div className="font-extrabold" style={{ color: '#2563eb' }}>{num(b.info.left)} л</div>
                      <div className="text-[10px] font-semibold flex justify-end gap-2">
                        <span style={{ color: DIESEL }}>Д {num(b.info.diesel)}</span>
                        <span style={{ color: PETROL }}>Б {num(b.info.petrol)}</span>
                      </div>
                    </div>
                  </div>
                  {b.info.cap > 0 ? (
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="flex-1 h-2 rounded-full bg-stone-100 overflow-hidden">
                        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${pct * 100}%`, background: fillColor(pct) }} />
                      </div>
                      <span className="text-xs font-semibold w-9 text-right" style={{ color: fillColor(pct) }}>{Math.round(pct * 100)}%</span>
                    </div>
                  ) : (
                    <div className="text-[10px] text-gray-400 mt-1">ёмкость бака не указана</div>
                  )}
                </div>
              )
            })}
          </div>
          <div className="mt-4 pt-4 border-t border-gray-100">
            <div className="flex items-center gap-2 text-sm font-semibold"><Fuel size={16} style={{ color: '#2563eb' }} /> Общий остаток</div>
            <div className="mt-2 flex items-center gap-3">
              <div className="text-2xl font-extrabold" style={{ color: '#2563eb' }}>{num(totalLeft)} л</div>
              <div className="flex-1 h-3 rounded-full bg-stone-100 overflow-hidden">
                <div className="h-full rounded-full transition-all duration-1000" style={{ width: `${totalPct * 100}%`, background: fillColor(totalPct) }} />
              </div>
              <div className="text-sm font-bold" style={{ color: fillColor(totalPct) }}>{Math.round(totalPct * 100)}%</div>
            </div>
            <div className="mt-2 flex gap-4 text-xs text-gray-500">
              <span className="flex items-center gap-1"><i className="w-2 h-2 rounded-full" style={{ background: DIESEL }} /> Дизель: {num(totalDiesel)} л</span>
              <span className="flex items-center gap-1"><i className="w-2 h-2 rounded-full" style={{ background: PETROL }} /> Бензин: {num(totalPetrol)} л</span>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-extrabold text-lg flex items-center gap-2">
            {byUnitMode ? <Building2 size={20} /> : <Car size={20} />}
            {byUnitMode ? 'По подразделениям' : 'По машинам'}
          </h2>
          {!byUnitMode && (
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input className="input pl-9 sm:max-w-xs" placeholder="Поиск..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          )}
        </div>

        <div className="grid grid-cols-12 gap-2 items-center mb-2 text-xs font-bold text-gray-400 uppercase tracking-wide px-1 border-b border-gray-100 pb-2">
          <button className="col-span-3 flex items-center gap-1 text-left hover:text-gray-700" onClick={() => toggleSort('label')}>{byUnitMode ? 'Подразделение' : 'Машина'} <ArrowUpDown size={12} /></button>
          <button className="col-span-2 flex items-center justify-end gap-1 hover:text-gray-700" onClick={() => toggleSort('used')}>Расход <ArrowUpDown size={12} /></button>
          <button className="col-span-2 flex items-center justify-end gap-1 hover:text-gray-700" onClick={() => toggleSort('filled')}>Заправка <ArrowUpDown size={12} /></button>
          <button className="col-span-2 flex items-center justify-end gap-1 hover:text-gray-700" onClick={() => toggleSort('left')}>Остаток <ArrowUpDown size={12} /></button>
          <div className="col-span-2 text-right">Заполнение</div>
          <div className="col-span-1 text-right">Машин</div>
        </div>

        <div className="space-y-1">
          {sortedParts.length === 0 && !loading && <p className="text-gray-400 py-4">Нет данных</p>}
          {sortedParts.map((p, idx) => {
            const info = infoFor(p)
            const pct = info.cap > 0 ? Math.min(1, (info.capLeft ?? info.left) / info.cap) : 0
            const color = fillColor(pct)
            return (
              <div key={p.id} className="grid grid-cols-12 gap-2 items-center py-3 border-b border-gray-50 last:border-0 px-1 hover:bg-stone-50 transition animate-slideUp" style={{ animationDelay: `${idx * 40}ms` }}>
                <div className="col-span-3 min-w-0">
                  <span className="font-bold truncate block text-sm">{p.label}</span>
                  {p.sublabel && <span className="text-xs text-gray-400 block truncate">{p.sublabel}</span>}
                </div>
                <div className="col-span-2 text-right text-sm font-bold" style={{ color: USED }}>{num(p.used)}</div>
                <div className="col-span-2 text-right text-sm font-bold" style={{ color: FILLED }}>{num(p.filled)}</div>
                <div className="col-span-2 text-right text-sm font-bold" style={{ color }}>
                  {num(info.left)}
                  <div className="text-[10px] flex justify-end gap-2 mt-0.5">
                    <span style={{ color: DIESEL }}>Д:{num(info.diesel)}</span>
                    <span style={{ color: PETROL }}>Б:{num(info.petrol)}</span>
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-2 rounded-full bg-stone-100 overflow-hidden">
                      <div className="h-full rounded-full transition-all duration-1000" style={{ width: `${pct * 100}%`, background: color }} />
                    </div>
                    <span className="text-xs font-semibold text-gray-500 w-9 text-right">{Math.round(pct * 100)}%</span>
                  </div>
                </div>
                <div className="col-span-1 text-right text-sm font-bold text-gray-600">{byUnitMode ? (p.trips ? Object.keys(leftByVehicle).length ? '' : '' : '') : 1}</div>
              </div>
            )
          })}
        </div>

        {sortedParts.length > 0 && (
          <div className="grid grid-cols-12 gap-2 items-center pt-4 mt-2 border-t-2 border-gray-200 px-1">
            <div className="col-span-3 font-extrabold text-base text-gray-800">Итого:</div>
            <div className="col-span-2 text-right font-bold" style={{ color: USED }}>{num(totalUsed)}</div>
            <div className="col-span-2 text-right font-bold" style={{ color: FILLED }}>{num(totalFilled)}</div>
            <div className="col-span-2 text-right font-bold" style={{ color: fillColor(totalPct) }}>
              {num(totalLeft)}
              <div className="text-[10px] flex justify-end gap-2 mt-0.5">
                <span style={{ color: DIESEL }}>Д:{num(totalDiesel)}</span>
                <span style={{ color: PETROL }}>Б:{num(totalPetrol)}</span>
              </div>
            </div>
            <div className="col-span-2">
              <div className="flex items-center gap-2">
                <div className="flex-1 h-3 rounded-full bg-stone-100 overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-1000" style={{ width: `${totalPct * 100}%`, background: fillColor(totalPct) }} />
                </div>
                <span className="text-sm font-bold" style={{ color: fillColor(totalPct) }}>{Math.round(totalPct * 100)}%</span>
              </div>
            </div>
            <div className="col-span-1 text-right font-bold text-gray-800">{totalVehicles}</div>
          </div>
        )}
      </div>
    </div>
  )
}
