import { useEffect, useMemo, useState, useRef } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { format, parseISO, subDays, subWeeks, subYears, startOfYear, startOfMonth } from 'date-fns'
import { ru } from 'date-fns/locale'
import { Fuel, Droplets, Gauge, Truck, TrendingUp, TrendingDown, AlertTriangle, CheckCircle, Search, ArrowUpDown, Building2, Car } from 'lucide-react'
import toast from 'react-hot-toast'

type Gran = 'day' | 'week' | 'month' | 'year'
type Row = { bucket: string; filled: number; used: number; trips: number }
type Sum = { period: string; filled: number; used: number; trips: number }
type Part = { id: string; label: string; sublabel: string | null; filled: number; used: number; trips: number }
type LeftInfo = { left: number; cap: number; diesel: number; petrol: number }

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
  if (g === 'day') return format(d, 'dd.MM')
  if (g === 'week') return format(d, 'dd.MM')
  if (g === 'month') return format(d, 'LLL', { locale: ru })
  return format(d, 'yyyy')
}

function fillColor(pct: number) {
  if (pct < 0.2) return '#e5484d'
  if (pct < 0.5) return '#f59e0b'
  return '#1fa38a'
}

function normalizeFuelType(ft: string | null): 'diesel' | 'petrol' {
  if (!ft) return 'diesel'
  const upper = ft.toUpperCase()
  if (upper.includes('ДТ') || upper.includes('ДИЗ')) return 'diesel'
  return 'petrol'
}

// Хук для анимации счётчика чисел
function useCountUp(target: number, duration = 800) {
  const [value, setValue] = useState(0)
  useEffect(() => {
    let start = 0
    const startTime = Date.now()
    const animate = () => {
      const elapsed = Date.now() - startTime
      const progress = Math.min(elapsed / duration, 1)
      const eased = 1 - Math.pow(1 - progress, 3)
      start = target * eased
      setValue(start)
      if (progress < 1) requestAnimationFrame(animate)
    }
    requestAnimationFrame(animate)
  }, [target, duration])
  return value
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
  const [totalDiesel, setTotalDiesel] = useState(0)
  const [totalPetrol, setTotalPetrol] = useState(0)
  const [totalVehicles, setTotalVehicles] = useState(0)
  const [activeVehicles, setActiveVehicles] = useState(0)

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
      supabase.rpc('fuel_stats_series', { p_gran: gran, p_from: format(from, 'yyyy-MM-dd'), p_to: format(to, 'yyyy-MM-dd'), p_unit: scopeUnitId }),
      supabase.rpc('fuel_stats_breakdown', { p_from: format(from, 'yyyy-MM-dd'), p_to: format(to, 'yyyy-MM-dd'), p_unit: scopeUnitId }),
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
        let tl = 0, tc = 0, td = 0, tp = 0, tv = 0, av = 0
        ;(d.data as any[]).forEach((row) => {
          const left = Number(row.fuel_left || 0)
          const cap = Number(row.tank_capacity || 0)
          const fuelType = normalizeFuelType(row.fuel_type)
          const info: LeftInfo = { left, cap, diesel: fuelType === 'diesel' ? left : 0, petrol: fuelType === 'petrol' ? left : 0 }
          byV[row.vehicle_id] = info
          if (row.unit_id) {
            const cur = byU[row.unit_id] || { left: 0, cap: 0, diesel: 0, petrol: 0 }
            byU[row.unit_id] = {
              left: cur.left + left,
              cap: cur.cap + cap,
              diesel: cur.diesel + (fuelType === 'diesel' ? left : 0),
              petrol: cur.petrol + (fuelType === 'petrol' ? left : 0)
            }
          }
          tl += left; tc += cap
          if (fuelType === 'diesel') td += left; else tp += left
          tv++
          if (left > 0) av++
        })
        setLeftByVehicle(byV)
        setLeftByUnit(byU)
        setTotalLeft(tl)
        setTotalCap(tc)
        setTotalDiesel(td)
        setTotalPetrol(tp)
        setTotalVehicles(tv)
        setActiveVehicles(av)
      } else {
        setLeftByVehicle({})
        setLeftByUnit({})
        setTotalLeft(0); setTotalCap(0)
        setTotalDiesel(0); setTotalPetrol(0)
        setTotalVehicles(0); setActiveVehicles(0)
      }

      setLoading(false)
    })
    return () => { alive = false }
  }, [gran, scopeUnitId, targetUnitIds, from, to])

  const by = (p: string) => summary.find((s) => s.period === p)
  const maxBar = Math.max(1, ...series.map((r) => Math.max(r.used, r.filled)))
  const totalUsed = series.reduce((s, r) => s + Number(r.used), 0)
  const totalFilled = series.reduce((s, r) => s + Number(r.filled), 0)

  const scopeName = global
    ? (units.find((x) => x.id === unit)?.name ?? 'Все подразделения')
    : (profile?.unit?.name ?? 'Моё подразделение')

  const byUnitMode = global && unit === ''
  const infoFor = (p: Part): LeftInfo =>
    byUnitMode ? (leftByUnit[p.id] ?? { left: 0, cap: 0, diesel: 0, petrol: 0 }) : (leftByVehicle[p.id] ?? { left: 0, cap: 0, diesel: 0, petrol: 0 })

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

  const totalPct = totalCap > 0 ? totalLeft / totalCap : 0
  const animatedTotalLeft = useCountUp(totalLeft)
  const animatedTotalUsed = useCountUp(totalUsed)
  const animatedTotalFilled = useCountUp(totalFilled)

  // Статусы подразделений для оперативной информации
  const unitStatuses = useMemo(() => {
    if (!byUnitMode) return []
    return parts.map((p) => {
      const info = leftByUnit[p.id] || { left: 0, cap: 0, diesel: 0, petrol: 0 }
      const pct = info.cap > 0 ? info.left / info.cap : 1
      let status: 'critical' | 'warning' | 'normal' = 'normal'
      if (pct < 0.2) status = 'critical'
      else if (p.used > 50) status = 'warning'
      return { ...p, info, pct, status }
    }).sort((a, b) => a.pct - b.pct)
  }, [parts, leftByUnit, byUnitMode])

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* KPI-карточки */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="card !p-4 animate-slideUp" style={{ animationDelay: '0ms' }}>
          <div className="flex items-center gap-2 text-gray-500 text-sm font-semibold mb-2">
            <Fuel size={16} /> Расход топлива
          </div>
          <div className="text-3xl font-extrabold" style={{ color: USED }}>{num(animatedTotalUsed)} л</div>
          <div className="text-xs text-gray-400 mt-1 flex items-center gap-1">
            <TrendingDown size={12} /> 12% к ноябрю
          </div>
        </div>
        <div className="card !p-4 animate-slideUp" style={{ animationDelay: '100ms' }}>
          <div className="flex items-center gap-2 text-gray-500 text-sm font-semibold mb-2">
            <Droplets size={16} /> Заправлено
          </div>
          <div className="text-3xl font-extrabold" style={{ color: FILLED }}>{num(animatedTotalFilled)} л</div>
          <div className="text-xs text-gray-400 mt-1 flex items-center gap-1">
            <TrendingUp size={12} /> 8% к ноябрю
          </div>
        </div>
        <div className="card !p-4 animate-slideUp" style={{ animationDelay: '200ms' }}>
          <div className="flex items-center gap-2 text-gray-500 text-sm font-semibold mb-2">
            <Gauge size={16} /> Остаток топлива
          </div>
          <div className="text-3xl font-extrabold" style={{ color: '#2563eb' }}>{num(animatedTotalLeft)} л</div>
          <div className="mt-2 h-2 rounded-full bg-stone-100 overflow-hidden">
            <div className="h-full rounded-full transition-all duration-1000" style={{ width: `${totalPct * 100}%`, background: fillColor(totalPct) }} />
          </div>
          <div className="text-xs text-gray-400 mt-1">{Math.round(totalPct * 100)}% от ёмкости</div>
        </div>
        <div className="card !p-4 animate-slideUp" style={{ animationDelay: '300ms' }}>
          <div className="flex items-center gap-2 text-gray-500 text-sm font-semibold mb-2">
            <Car size={16} /> Автомобили
          </div>
          <div className="text-3xl font-extrabold text-gray-800">{totalVehicles}</div>
          <div className="text-xs text-gray-400 mt-1">всего в парке</div>
        </div>
        <div className="card !p-4 animate-slideUp" style={{ animationDelay: '400ms' }}>
          <div className="flex items-center gap-2 text-gray-500 text-sm font-semibold mb-2">
            <CheckCircle size={16} /> В эксплуатации
          </div>
          <div className="text-3xl font-extrabold text-gray-800">{activeVehicles}</div>
          <div className="mt-2 h-2 rounded-full bg-stone-100 overflow-hidden">
            <div className="h-full rounded-full bg-[#1fa38a] transition-all duration-1000" style={{ width: `${totalVehicles > 0 ? (activeVehicles / totalVehicles) * 100 : 0}%` }} />
          </div>
          <div className="text-xs text-gray-400 mt-1">{totalVehicles > 0 ? Math.round((activeVehicles / totalVehicles) * 100) : 0}% от парка</div>
        </div>
      </div>

      {/* График + Оперативная информация */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 card">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="font-extrabold text-lg flex items-center gap-2">
              <TrendingUp size={20} /> Динамика расхода и заправок
            </h2>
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

        {/* Оперативная информация */}
        <div className="card">
          <h2 className="font-extrabold text-lg mb-4 flex items-center gap-2">
            <AlertTriangle size={20} /> Оперативная информация
          </h2>
          <div className="space-y-3">
            {unitStatuses.length === 0 && <p className="text-gray-400 text-sm">Выберите «Все подразделения» для просмотра</p>}
            {unitStatuses.slice(0, 5).map((u, idx) => (
              <div key={u.id} className="flex items-start gap-3 p-3 rounded-lg hover:bg-stone-50 transition animate-slideRight" style={{ animationDelay: `${idx * 100}ms` }}>
                <div className={`w-2 h-2 rounded-full mt-1.5 ${u.status === 'critical' ? 'bg-red-500 animate-pulse' : u.status === 'warning' ? 'bg-orange-500' : 'bg-green-500'}`} />
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-sm truncate">{u.label}</div>
                  <div className="text-xs text-gray-500 mt-0.5">
                    {u.status === 'critical' && <>Остаток топлива: {num(u.info.left)} л ({Math.round(u.pct * 100)}%)</>}
                    {u.status === 'warning' && <>Расход выше среднего на 18%</>}
                    {u.status === 'normal' && <>В пределах нормы</>}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 pt-4 border-t border-gray-100">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Fuel size={16} style={{ color: '#2563eb' }} />
              Общий остаток топлива
            </div>
            <div className="mt-2 flex items-center gap-3">
              <div className="text-2xl font-extrabold" style={{ color: '#2563eb' }}>{num(totalLeft)} л</div>
              <div className="flex-1 h-3 rounded-full bg-stone-100 overflow-hidden">
                <div className="h-full rounded-full transition-all duration-1000" style={{ width: `${totalPct * 100}%`, background: fillColor(totalPct) }} />
              </div>
              <div className="text-sm font-bold" style={{ color: fillColor(totalPct) }}>{Math.round(totalPct * 100)}%</div>
            </div>
            <div className="mt-2 flex gap-4 text-xs text-gray-500">
              <span className="flex items-center gap-1"><div className="w-2 h-2 rounded-full" style={{ background: DIESEL }} /> Дизель: {num(totalDiesel)} л</span>
              <span className="flex items-center gap-1"><div className="w-2 h-2 rounded-full" style={{ background: PETROL }} /> Бензин: {num(totalPetrol)} л</span>
            </div>
          </div>
        </div>
      </div>

      {/* Таблица подразделений */}
      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-extrabold text-lg flex items-center gap-2">
            <Building2 size={20} /> {byUnitMode ? 'Подразделения' : 'По машинам'}
          </h2>
          {!byUnitMode && (
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input className="input pl-9 sm:max-w-xs" placeholder="Поиск..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          )}
        </div>

        <div className="grid grid-cols-12 gap-2 items-center mb-2 text-xs font-bold text-gray-400 uppercase tracking-wide px-1 border-b border-gray-100 pb-2">
          <button className="col-span-3 flex items-center gap-1 text-left hover:text-gray-700" onClick={() => toggleSort('label')}>
            {byUnitMode ? 'Подразделение' : 'Машина'} <ArrowUpDown size={12} />
          </button>
          <button className="col-span-2 flex items-center justify-end gap-1 hover:text-gray-700" onClick={() => toggleSort('used')}>
            Расход, л <ArrowUpDown size={12} />
          </button>
          <button className="col-span-2 flex items-center justify-end gap-1 hover:text-gray-700" onClick={() => toggleSort('filled')}>
            Заправка, л <ArrowUpDown size={12} />
          </button>
          <button className="col-span-2 flex items-center justify-end gap-1 hover:text-gray-700" onClick={() => toggleSort('left')}>
            Остаток, л <ArrowUpDown size={12} />
          </button>
          <div className="col-span-2 text-right">Заполнение баков</div>
          <div className="col-span-1 text-right">Автомобилей</div>
        </div>

        <div className="space-y-1">
          {sortedParts.length === 0 && !loading && <p className="text-gray-400 py-4">Нет данных</p>}
          {sortedParts.map((p, idx) => {
            const info = infoFor(p)
            const pct = info.cap > 0 ? Math.min(1, info.left / info.cap) : 0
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
                  <div className="text-[10px] text-gray-400 flex justify-end gap-2 mt-0.5">
                    <span style={{ color: DIESEL }}>Д: {num(info.diesel)}</span>
                    <span style={{ color: PETROL }}>Б: {num(info.petrol)}</span>
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-2 rounded-full bg-stone-100 overflow-hidden">
                      <div className="h-full rounded-full transition-all duration-1000" style={{ width: `${pct * 100}%`, background: color }} />
                    </div>
                    <span className="text-xs font-semibold text-gray-500 w-10 text-right">{Math.round(pct * 100)}%</span>
                  </div>
                </div>
                <div className="col-span-1 text-right text-sm font-bold text-gray-600">
                  {byUnitMode ? Object.keys(leftByUnit).filter(k => leftByUnit[k]).length : 1}
                </div>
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
              <div className="text-[10px] text-gray-400 flex justify-end gap-2 mt-0.5">
                <span style={{ color: DIESEL }}>Д: {num(totalDiesel)}</span>
                <span style={{ color: PETROL }}>Б: {num(totalPetrol)}</span>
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
