import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { format, parseISO, subDays, startOfMonth, startOfYear } from 'date-fns'
import { ru } from 'date-fns/locale'
import {
  Fuel,
  Droplets,
  Gauge,
  Truck,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  CheckCircle,
  Search,
  ArrowUpDown,
  Building2,
} from 'lucide-react'
import toast from 'react-hot-toast'

type Gran = 'week' | 'month' | 'year'
type Row = { bucket: string; filled: number; used: number; trips: number }
type Sum = { period: string; filled: number; used: number; trips: number }
type Part = { id: string; label: string; sublabel: string | null; filled: number; used: number; trips: number }
type LeftInfo = { left: number; cap: number }

const USED = '#e5484d'
const FILLED = '#1fa38a'
const num = (v: number) => Number(v).toLocaleString('ru-RU', { maximumFractionDigits: 1 })
const iso = (d: Date) => format(d, 'yyyy-MM-dd')

const PERIODS: { id: Gran; label: string }[] = [
  { id: 'week', label: '7 дней' },
  { id: 'month', label: 'Месяц' },
  { id: 'year', label: 'Год' },
]

function range(g: Gran): [Date, Date] {
  const now = new Date()
  if (g === 'week') return [subDays(now, 6), now]
  if (g === 'month') return [startOfMonth(now), now]
  return [startOfYear(now), now]
}

function bucketLabel(b: string, g: Gran) {
  const d = parseISO(b)
  if (g === 'week') return format(d, 'dd.MM')
  if (g === 'month') return format(d, 'dd.MM')
  return format(d, 'MMM', { locale: ru })
}

function fillColor(pct: number) {
  if (pct < 0.2) return '#e5484d'
  if (pct < 0.5) return '#f5a623'
  return '#1fa38a'
}

type SortKey = 'label' | 'used' | 'filled' | 'left'
type SortDir = 'asc' | 'desc'

export default function StatsPage() {
  const { profile, accessibleUnitIds } = useAuth()
  const global = profile?.role === 'admin' || profile?.role === 'upo_chief'
  const [gran, setGran] = useState<Gran>('month')
  const [unit, setUnit] = useState('')
  const [units, setUnits] = useState<{ id: string; name: string }[]>([])
  const [summary, setSummary] = useState<Sum[]>([])
  const [series, setSeries] = useState<Row[]>([])
  const [parts, setParts] = useState<Part[]>([])
  const [loading, setLoading] = useState(true)

  const [leftByVehicle, setLeftByVehicle] = useState<Record<string, LeftInfo>>({})
  const [leftByUnit, setLeftByUnit] = useState<Record<string, LeftInfo>>({})
  const [totalLeft, setTotalLeft] = useState(0)
  const [totalCap, setTotalCap] = useState(0)
  const [totalVehicles, setTotalVehicles] = useState(0)

  const [sortKey, setSortKey] = useState<SortKey>('used')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [search, setSearch] = useState('')

  const [from, to] = useMemo(() => range(gran), [gran])
  const scopeUnitId = global ? (unit || null) : (profile?.unit_id ?? null)

  const targetUnitIds = useMemo(() => {
    if (global) {
      if (unit) return [unit]
      return units.map((u) => u.id)
    }
    return accessibleUnitIds.length > 0 ? accessibleUnitIds : []
  }, [global, unit, units, accessibleUnitIds])

  useEffect(() => {
    if (global) {
      supabase.from('units').select('id, name').eq('is_active', true).order('name').then(({ data }) => {
        setUnits(data ?? [])
      })
    }
  }, [global])

  useEffect(() => {
    let alive = true
    setLoading(true)

    const fuelLeftPromise = targetUnitIds.length > 0
      ? supabase.rpc('get_current_fuel_left', { p_unit_ids: targetUnitIds })
      : Promise.resolve({ data: [], error: null })

    Promise.all([
      supabase.rpc('fuel_stats_summary', { p_unit: scopeUnitId }),
      supabase.rpc('fuel_stats_series', { p_gran: gran, p_from: iso(from), p_to: iso(to), p_unit: scopeUnitId }),
      supabase.rpc('fuel_stats_breakdown', { p_from: iso(from), p_to: iso(to), p_unit: scopeUnitId }),
      fuelLeftPromise,
    ]).then(([a, b, c, d]) => {
      if (!alive) return
      const err = a.error || b.error || c.error || d?.error
      if (err) toast.error(err.message)

      setSummary((a.data as Sum[]) ?? [])
      setSeries((b.data as Row[]) ?? [])
      setParts((c.data as Part[]) ?? [])

      if (d?.data) {
        const byV: Record<string, LeftInfo> = {}
        const byU: Record<string, LeftInfo> = {}
        let tl = 0, tc = 0
        ;(d.data as any[]).forEach((row) => {
          const left = Number(row.fuel_left || 0)
          const cap = Number(row.tank_capacity || 0)
          byV[row.vehicle_id] = { left, cap }
          if (row.unit_id) {
            const cur = byU[row.unit_id] || { left: 0, cap: 0 }
            byU[row.unit_id] = { left: cur.left + left, cap: cur.cap + cap }
          }
          tl += left; tc += cap
        })
        setLeftByVehicle(byV); setLeftByUnit(byU)
        setTotalLeft(tl); setTotalCap(tc)
      } else {
        setLeftByVehicle({}); setLeftByUnit({})
        setTotalLeft(0); setTotalCap(0)
      }
      setLoading(false)
    })
    return () => { alive = false }
  }, [gran, scopeUnitId, targetUnitIds, from, to])

  useEffect(() => {
    if (targetUnitIds.length > 0) {
      supabase
        .from('vehicles')
        .select('id', { count: 'exact' })
        .in('unit_id', targetUnitIds)
        .eq('is_active', true)
        .then(({ count }) => setTotalVehicles(count ?? 0))
    } else {
      setTotalVehicles(0)
    }
  }, [targetUnitIds])

  const by = (p: string) => summary.find((s) => s.period === p)
  const currentPeriod = by(gran === 'week' ? 'week' : gran === 'month' ? 'month' : 'year')
  const prevPeriod = by(gran === 'week' ? 'day' : gran === 'month' ? 'week' : 'month')

  const totalUsed = currentPeriod?.used ?? 0
  const totalFilled = currentPeriod?.filled ?? 0
  const prevUsed = prevPeriod?.used ?? 0
  const prevFilled = prevPeriod?.filled ?? 0

  const usedChange = prevUsed > 0 ? ((totalUsed - prevUsed) / prevUsed) * 100 : 0
  const filledChange = prevFilled > 0 ? ((totalFilled - prevFilled) / prevFilled) * 100 : 0

  const totalPct = totalCap > 0 ? totalLeft / totalCap : 0
  const maxBar = Math.max(1, ...series.map((r) => Math.max(Number(r.used), Number(r.filled))))

  const scopeName = global
    ? (units.find((x) => x.id === unit)?.name ?? 'Все подразделения')
    : (profile?.unit?.name ?? 'Моё подразделение')

  const byUnitMode = global && unit === ''
  const infoFor = (p: Part): LeftInfo =>
    byUnitMode ? (leftByUnit[p.id] ?? { left: 0, cap: 0 }) : (leftByVehicle[p.id] ?? { left: 0, cap: 0 })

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
      else if (sortKey === 'left') { av = infoFor(a).left; bv = infoFor(b).left }
      else { av = 0; bv = 0 }
      const cmp = typeof av === 'string' ? av.localeCompare(String(bv)) : Number(av) - Number(bv)
      return sortDir === 'asc' ? cmp : -cmp
    })
    return arr
  }, [parts, search, sortKey, sortDir, byUnitMode, leftByVehicle, leftByUnit])

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortKey(k); setSortDir(k === 'label' ? 'asc' : 'desc') }
  }

  const alerts = useMemo(() => {
    const result: { icon: React.ReactNode; title: string; desc: string; color: string }[] = []
    
    const lowFuelUnits = parts.filter((p) => {
      const info = infoFor(p)
      return info.cap > 0 && info.left / info.cap < 0.2
    })
    if (lowFuelUnits.length > 0) {
      result.push({
        icon: <AlertTriangle size={16} className="text-red-500" />,
        title: `${lowFuelUnits.length} подразделений с низким остатком`,
        desc: 'Требуется срочная заправка',
        color: 'red',
      })
    }

    if (totalCap > 0) {
      result.push({
        icon: <Fuel size={16} className="text-blue-500" />,
        title: 'Общий остаток топлива',
        desc: `${num(totalLeft)} л из ${num(totalCap)} л (${Math.round(totalPct * 100)}%)`,
        color: 'blue',
      })
    }

    if (result.length === 0) {
      result.push({
        icon: <CheckCircle size={16} className="text-green-500" />,
        title: 'Все показатели в норме',
        desc: 'Проблем не обнаружено',
        color: 'green',
      })
    }

    return result
  }, [parts, totalLeft, totalCap, totalPct, byUnitMode, leftByVehicle, leftByUnit])

  return (
    <div className="space-y-5">
      {/* Шапка */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Расход и заправка топлива</h1>
          <p className="text-gray-500 mt-1 flex items-center gap-1.5">
            <Building2 size={16} />{scopeName}
          </p>
        </div>
        {global && (
          <select className="input sm:max-w-xs" value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="">Все подразделения</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        )}
      </div>

      {/* KPI Карточки */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="card !p-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-gray-400">
            <Fuel size={14} className="text-red-500" />
            Расход топлива
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-black" style={{ color: USED }}>
              {num(totalUsed)}
            </span>
            <span className="text-xs font-semibold text-gray-400">л</span>
          </div>
          <div className={`mt-1 flex items-center gap-1 text-xs font-bold ${usedChange >= 0 ? 'text-red-500' : 'text-green-500'}`}>
            {usedChange >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
            {Math.abs(usedChange).toFixed(0)}% к пред. периоду
          </div>
        </div>

        <div className="card !p-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-gray-400">
            <Droplets size={14} className="text-teal-500" />
            Заправлено
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-black" style={{ color: FILLED }}>
              {num(totalFilled)}
            </span>
            <span className="text-xs font-semibold text-gray-400">л</span>
          </div>
          <div className={`mt-1 flex items-center gap-1 text-xs font-bold ${filledChange >= 0 ? 'text-teal-500' : 'text-red-500'}`}>
            {filledChange >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
            {Math.abs(filledChange).toFixed(0)}% к пред. периоду
          </div>
        </div>

        <div className="card !p-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-gray-400">
            <Gauge size={14} className="text-blue-500" />
            Остаток топлива
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-blue-600">
              {num(totalLeft)}
            </span>
            <span className="text-xs font-semibold text-gray-400">л</span>
          </div>
          <div className="text-xs text-gray-500 mt-1">
            из {num(totalCap)} л ({Math.round(totalPct * 100)}%)
          </div>
          {totalCap > 0 && (
            <div className="mt-2 h-2 rounded-full bg-stone-100 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{ width: `${totalPct * 100}%`, background: fillColor(totalPct) }}
              />
            </div>
          )}
        </div>

        <div className="card !p-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-gray-400">
            <Truck size={14} className="text-purple-500" />
            Автомобили
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-slate-900">
              {totalVehicles}
            </span>
          </div>
          <div className="text-xs text-gray-500 mt-1">всего в парке</div>
        </div>

        <div className="card !p-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-gray-400">
            <CheckCircle size={14} className="text-green-500" />
            В эксплуатации
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-slate-900">
              {totalVehicles}
            </span>
          </div>
          <div className="text-xs text-gray-500 mt-1">100% от парка</div>
        </div>
      </div>

      {/* График и оперативная информация */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* График */}
        <div className="lg:col-span-2 card">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="font-extrabold text-lg">Динамика расхода и заправок</h2>
            <div className="grid grid-cols-3 gap-1 bg-stone-100 rounded-xl p-1">
              {PERIODS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setGran(p.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    gran === p.id
                      ? 'bg-white shadow-sm text-[#8a1c2b]'
                      : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="h-56 grid place-items-center text-gray-400">Загрузка...</div>
          ) : series.length === 0 ? (
            <div className="h-56 grid place-items-center text-gray-400">Нет данных за период</div>
          ) : (
            <div className="overflow-x-auto -mx-1 px-1">
              <div className="flex items-end gap-2 h-56 pt-6" style={{ minWidth: series.length * 48 }}>
                {series.map((r) => {
                  const u = Number(r.used)
                  const f = Number(r.filled)
                  const usedH = (u / maxBar) * 82
                  const filledH = (f / maxBar) * 82
                  return (
                    <div key={r.bucket} className="flex-1 min-w-[40px] h-full flex flex-col justify-end">
                      <div className="flex items-end justify-center gap-1 flex-1">
                        <div className="flex-1 max-w-[18px] flex flex-col justify-end h-full items-center group" title={`Расход: ${num(u)} л`}>
                          <div className="relative w-full flex flex-col justify-end h-full">
                            {u > 0 && (
                              <span className="text-[9px] font-bold text-center mb-0.5" style={{ color: USED }}>{num(u)}</span>
                            )}
                            <div
                              className="w-full rounded-t-md transition-all duration-500 hover:opacity-80"
                              style={{
                                height: `${Math.max(usedH, u > 0 ? 3 : 0)}%`,
                                background: `linear-gradient(180deg, ${USED} 0%, ${USED}cc 100%)`,
                              }}
                            />
                          </div>
                        </div>
                        <div className="flex-1 max-w-[18px] flex flex-col justify-end h-full items-center group" title={`Заправка: ${num(f)} л`}>
                          <div className="relative w-full flex flex-col justify-end h-full">
                            {f > 0 && (
                              <span className="text-[9px] font-bold text-center mb-0.5" style={{ color: FILLED }}>{num(f)}</span>
                            )}
                            <div
                              className="w-full rounded-t-md transition-all duration-500 hover:opacity-80"
                              style={{
                                height: `${Math.max(filledH, f > 0 ? 3 : 0)}%`,
                                background: `linear-gradient(180deg, ${FILLED} 0%, ${FILLED}cc 100%)`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                      <div className="text-center text-[10px] font-semibold text-gray-500 mt-2">
                        {bucketLabel(r.bucket, gran)}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap items-center gap-4 text-xs font-semibold">
            <span className="flex items-center gap-1.5">
              <i className="w-3 h-3 rounded" style={{ background: USED }} />Расход
            </span>
            <span className="flex items-center gap-1.5">
              <i className="w-3 h-3 rounded" style={{ background: FILLED }} />Заправка
            </span>
          </div>
        </div>

        {/* Оперативная информация */}
        <div className="card">
          <h2 className="font-extrabold text-lg mb-4 flex items-center gap-2">
            <AlertTriangle size={18} className="text-amber-500" />
            Оперативная информация
          </h2>
          <div className="space-y-3">
            {alerts.map((alert, i) => (
              <div
                key={i}
                className={`p-3 rounded-lg border ${
                  alert.color === 'red'
                    ? 'bg-red-50 border-red-200'
                    : alert.color === 'blue'
                    ? 'bg-blue-50 border-blue-200'
                    : 'bg-green-50 border-green-200'
                }`}
              >
                <div className="flex items-start gap-2">
                  {alert.icon}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-gray-900">{alert.title}</div>
                    <div className="text-xs text-gray-600 mt-0.5">{alert.desc}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Таблица подразделений */}
      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-extrabold text-lg flex items-center gap-2">
            <Building2 size={18} />
            Подразделения
          </h2>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              className="input pl-9 sm:max-w-xs"
              placeholder="Поиск подразделения..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b-2 border-gray-100">
                <th className="text-left px-3 py-2 text-xs font-bold text-gray-400 uppercase tracking-wide">
                  <button className="flex items-center gap-1 hover:text-gray-700" onClick={() => toggleSort('label')}>
                    Подразделение <ArrowUpDown size={12} />
                  </button>
                </th>
                <th className="text-right px-3 py-2 text-xs font-bold text-gray-400 uppercase tracking-wide">
                  <button className="flex items-center gap-1 ml-auto hover:text-gray-700" onClick={() => toggleSort('used')}>
                    Расход, л <ArrowUpDown size={12} />
                  </button>
                </th>
                <th className="text-right px-3 py-2 text-xs font-bold text-gray-400 uppercase tracking-wide">
                  <button className="flex items-center gap-1 ml-auto hover:text-gray-700" onClick={() => toggleSort('filled')}>
                    Заправка, л <ArrowUpDown size={12} />
                  </button>
                </th>
                <th className="text-right px-3 py-2 text-xs font-bold text-gray-400 uppercase tracking-wide">
                  <button className="flex items-center gap-1 ml-auto hover:text-gray-700" onClick={() => toggleSort('left')}>
                    Остаток, л <ArrowUpDown size={12} />
                  </button>
                </th>
                <th className="text-right px-3 py-2 text-xs font-bold text-gray-400 uppercase tracking-wide">
                  Заполнение баков
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedParts.length === 0 && !loading && (
                <tr>
                  <td colSpan={5} className="px-3 py-12 text-center text-gray-400">
                    Нет данных
                  </td>
                </tr>
              )}
              {sortedParts.map((p) => {
                const info = infoFor(p)
                const pct = info.cap > 0 ? Math.min(1, info.left / info.cap) : 0
                const color = fillColor(pct)
                return (
                  <tr key={p.id} className="border-b border-gray-50 hover:bg-stone-50 transition">
                    <td className="px-3 py-3">
                      <div className="font-bold text-sm text-gray-900">{p.label}</div>
                      {p.sublabel && <div className="text-xs text-gray-500 mt-0.5">{p.sublabel}</div>}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <span className="font-bold text-sm" style={{ color: USED }}>{num(p.used)}</span>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <span className="font-bold text-sm" style={{ color: FILLED }}>{num(p.filled)}</span>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <span className="font-bold text-sm text-gray-900">{num(info.left)}</span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <div className="w-20 h-2 rounded-full bg-stone-100 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${pct * 100}%`, background: color }}
                          />
                        </div>
                        <span className="text-xs font-semibold text-gray-600 w-8 text-right">
                          {Math.round(pct * 100)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
            {sortedParts.length > 0 && (
              <tfoot>
                <tr className="bg-stone-50 font-bold">
                  <td className="px-3 py-3 text-gray-900">Итого:</td>
                  <td className="px-3 py-3 text-right" style={{ color: USED }}>{num(totalUsed)}</td>
                  <td className="px-3 py-3 text-right" style={{ color: FILLED }}>{num(totalFilled)}</td>
                  <td className="px-3 py-3 text-right text-gray-900">{num(totalLeft)}</td>
                  <td className="px-3 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <div className="w-20 h-2 rounded-full bg-stone-100 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${totalPct * 100}%`, background: fillColor(totalPct) }}
                        />
                      </div>
                      <span className="text-xs font-semibold text-gray-600 w-8 text-right">
                        {Math.round(totalPct * 100)}%
                      </span>
                    </div>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  )
}
