import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { format, parseISO, subDays, subWeeks, subYears, startOfYear } from 'date-fns'
import { ru } from 'date-fns/locale'
import { Building2, ArrowUpDown, Search, TrendingUp, Gauge, Flame, Battery } from 'lucide-react'
import toast from 'react-hot-toast'

type Gran = 'day' | 'week' | 'month' | 'year'
type Row = { bucket: string; filled: number; used: number; trips: number }
type Sum = { period: string; filled: number; used: number; trips: number }
type Part = { id: string; label: string; sublabel: string | null; filled: number; used: number; trips: number }
type LeftInfo = { left: number; cap: number }

const USED = '#e5484d'
const FILLED = '#1fa38a'
const LEFT = '#2563eb'
const num = (v: number) => Number(v).toLocaleString('ru-RU', { maximumFractionDigits: 1 })
const iso = (d: Date) => format(d, 'yyyy-MM-dd')

const TABS: { id: Gran; label: string }[] = [
  { id: 'day', label: '24ч' },
  { id: 'week', label: '7д' },
  { id: 'month', label: 'Мес' },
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
  if (pct < 0.5) return '#f5a623'
  return '#1fa38a'
}

type SortKey = 'label' | 'used' | 'filled' | 'left'
type SortDir = 'asc' | 'desc'

export default function StatsPage() {
  const { profile, accessibleUnitIds } = useAuth()
  const global = profile?.role === 'admin' || profile?.role === 'upo_chief'
  const [gran, setGran] = useState<Gran>('day')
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

  const by = (p: string) => summary.find((s) => s.period === p)
  const maxBar = Math.max(1, ...series.map((r) => Math.max(r.used, r.filled)))
  const totalUsed = series.reduce((s, r) => s + Number(r.used), 0)
  const totalFilled = series.reduce((s, r) => s + Number(r.filled), 0)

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

  const maxUsed = Math.max(1, ...parts.map((p) => p.used))
  const totalPct = totalCap > 0 ? totalLeft / totalCap : 0

  return (
    <div className="space-y-5">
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

      {/* KPI-карточки: 4 периода + 1 карточка "Остаток сейчас" */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { p: 'day', label: 'Сегодня', icon: Flame },
          { p: 'week', label: 'Неделя', icon: TrendingUp },
          { p: 'month', label: 'Месяц', icon: TrendingUp },
          { p: 'year', label: 'Год', icon: TrendingUp },
        ].map((c) => {
          const s = by(c.p)
          const Icon = c.icon
          return (
            <div key={c.p} className="card !p-4 hover:shadow-lg transition-all duration-300 hover:-translate-y-1">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-gray-400">
                <Icon size={14} className="text-red-500" /> {c.label}
              </div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="text-2xl font-black" style={{ color: USED }}>
                  {s ? num(s.used) : '—'}
                </span>
                <span className="text-xs font-semibold text-gray-400">л</span>
              </div>
              <div className="text-[11px] text-gray-500">расход</div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="text-lg font-bold" style={{ color: FILLED }}>
                  {s ? num(s.filled) : '—'}
                </span>
                <span className="text-xs font-semibold text-gray-400">л</span>
              </div>
              <div className="text-[11px] text-gray-500">заправка</div>
            </div>
          )
        })}

        {/* Карточка "Остаток сейчас" с общим остатком */}
        <div className="card !p-4 hover:shadow-lg transition-all duration-300 hover:-translate-y-1 border-l-4" style={{ borderLeftColor: LEFT }}>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-gray-400">
            <Gauge size={14} style={{ color: LEFT }} /> Остаток сейчас
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-black" style={{ color: LEFT }}>
              {totalCap > 0 ? num(totalLeft) : '—'}
            </span>
            <span className="text-xs font-semibold text-gray-400">л</span>
          </div>
          <div className="text-[11px] text-gray-500">
            из {totalCap > 0 ? num(totalCap) : '—'} л
            {totalCap > 0 && <span className="ml-1 font-semibold">({Math.round(totalPct * 100)}%)</span>}
          </div>
          {totalCap > 0 && (
            <div className="mt-2 h-2 rounded-full bg-stone-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-1000 ease-out ${totalPct < 0.2 ? 'animate-pulse' : ''}`}
                style={{
                  width: `${totalPct * 100}%`,
                  background: `linear-gradient(90deg, ${fillColor(totalPct)} 0%, ${fillColor(totalPct)}dd 100%)`
                }}
              />
            </div>
          )}
        </div>
      </div>

      {/* График */}
      <div className="card">
        {/* Итог крупно сверху */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-baseline gap-4">
            <div>
              <div className="text-[11px] uppercase font-bold text-gray-400 tracking-wide">Расход</div>
              <div className="flex items-baseline gap-1">
                <span className="text-3xl font-black" style={{ color: USED }}>{num(totalUsed)}</span>
                <span className="text-sm font-semibold text-gray-400">л</span>
              </div>
            </div>
            <div className="h-10 w-px bg-gray-200 hidden sm:block" />
            <div>
              <div className="text-[11px] uppercase font-bold text-gray-400 tracking-wide">Заправка</div>
              <div className="flex items-baseline gap-1">
                <span className="text-3xl font-black" style={{ color: FILLED }}>{num(totalFilled)}</span>
                <span className="text-sm font-semibold text-gray-400">л</span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-1 bg-stone-100 rounded-xl p-1">
            {TABS.map((t) => (
              <button key={t.id} onClick={() => setGran(t.id)}
                className={`px-4 py-2 rounded-lg text-sm font-bold transition-all duration-300 ${gran === t.id ? 'bg-white shadow-md text-[#8a1c2b] scale-105' : 'text-gray-500 hover:text-gray-700'}`}>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="h-64 grid place-items-center text-gray-400">
            <div className="w-8 h-8 border-4 border-gray-200 border-t-red-500 rounded-full animate-spin" />
          </div>
        ) : series.length === 0 ? (
          <div className="h-64 grid place-items-center text-gray-400">Нет данных за период</div>
        ) : (
          <div className="overflow-x-auto -mx-1 px-1">
            <div className="relative" style={{ minWidth: Math.max(series.length * 48, 600), height: 260 }}>
              {/* Сетка горизонтальных линий */}
              <div className="absolute inset-0 flex flex-col justify-between pointer-events-none" style={{ paddingBottom: 28 }}>
                {[1, 0.75, 0.5, 0.25, 0].map((pct, i) => (
                  <div key={i} className="relative w-full border-t border-dashed border-gray-100">
                    <span className="absolute -top-2 -left-1 text-[9px] text-gray-300 font-semibold">
                      {Math.round(maxBar * pct)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Столбцы расхода */}
              <div className="absolute inset-0 flex items-end gap-2 px-1" style={{ paddingBottom: 28 }}>
                {series.map((r, idx) => {
                  const usedH = (r.used / maxBar) * 100
                  return (
                    <div key={r.bucket} className="flex-1 min-w-[40px] h-full flex flex-col justify-end relative">
                      <div className="flex flex-col items-center justify-end h-full">
                        {/* Цифра расхода — всегда видна */}
                        {r.used > 0 && (
                          <span className="text-[10px] font-bold mb-1" style={{ color: USED }}>
                            {num(r.used)}
                          </span>
                        )}
                        {/* Столбец расхода */}
                        <div
                          className="w-full max-w-[22px] rounded-t-md transition-all duration-700 ease-out hover:opacity-80"
                          style={{
                            height: `${Math.max(usedH * 0.82, r.used > 0 ? 3 : 0)}%`,
                            background: `linear-gradient(180deg, ${USED} 0%, ${USED}cc 100%)`,
                          }}
                          title={`Расход: ${num(r.used)} л`}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Линия заправки поверх */}
              <svg
                className="absolute inset-0 pointer-events-none"
                style={{ paddingBottom: 28, height: 'calc(100% - 28px)' }}
                preserveAspectRatio="none"
                viewBox={`0 0 ${series.length} 100`}
              >
                {/* Линия */}
                <polyline
                  fill="none"
                  stroke={FILLED}
                  strokeWidth="0.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={series
                    .map((r, i) => {
                      const x = i + 0.5
                      const y = 100 - (r.filled / maxBar) * 100 * 0.82
                      return `${x},${y}`
                    })
                    .join(' ')}
                />
                {/* Точки */}
                {series.map((r, i) => {
                  const x = i + 0.5
                  const y = 100 - (r.filled / maxBar) * 100 * 0.82
                  if (r.filled <= 0) return null
                  return (
                    <circle
                      key={i}
                      cx={x}
                      cy={y}
                      r="0.9"
                      fill="white"
                      stroke={FILLED}
                      strokeWidth="0.4"
                    />
                  )
                })}
              </svg>

              {/* Цифры заправки над точками */}
              <div className="absolute inset-0 flex items-end gap-2 px-1 pointer-events-none" style={{ paddingBottom: 28 }}>
                {series.map((r) => (
                  <div key={r.bucket} className="flex-1 min-w-[40px] h-full relative">
                    {r.filled > 0 && (
                      <span
                        className="absolute text-[9px] font-bold whitespace-nowrap"
                        style={{
                          color: FILLED,
                          left: '50%',
                          transform: 'translateX(-50%)',
                          bottom: `${(r.filled / maxBar) * 100 * 0.82 + 2}%`,
                        }}
                      >
                        {num(r.filled)}
                      </span>
                    )}
                  </div>
                ))}
              </div>

              {/* Подписи дат снизу */}
              <div className="absolute bottom-0 left-0 right-0 flex gap-2 px-1">
                {series.map((r) => (
                  <div key={r.bucket} className="flex-1 min-w-[40px] text-center text-[10px] font-semibold text-gray-500">
                    {bucketLabel(r.bucket, gran)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Легенда */}
        <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap items-center gap-4 text-xs font-semibold">
          <span className="flex items-center gap-1.5">
            <i className="w-3 h-3 rounded" style={{ background: USED }} />
            Расход — столбцы
          </span>
          <span className="flex items-center gap-1.5">
            <i className="w-3 h-0.5 rounded" style={{ background: FILLED, height: 2 }} />
            <i className="w-2 h-2 rounded-full border-2" style={{ borderColor: FILLED }} />
            Заправка — линия
          </span>
        </div>
      </div>

      {/* Таблица подразделений / машин */}
      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-extrabold text-lg flex items-center gap-2">
            {byUnitMode ? <Building2 size={20} /> : <Gauge size={20} />}
            {byUnitMode ? 'По подразделениям' : 'По машинам'}
          </h2>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input className="input pl-9 sm:max-w-xs" placeholder="Поиск..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>

        {/* Десктопная шапка (скрыта на мобильных) */}
        <div className="hidden sm:grid grid-cols-12 gap-2 items-center mb-2 text-xs font-bold text-gray-400 uppercase tracking-wide px-3 border-b-2 border-gray-100 pb-2">
          <button className="col-span-4 flex items-center gap-1 text-left hover:text-gray-700 transition-colors" onClick={() => toggleSort('label')}>
            {byUnitMode ? 'Подразделение' : 'Машина'} <ArrowUpDown size={12} />
          </button>
          <button className="col-span-2 flex items-center justify-end gap-1 hover:text-gray-700 transition-colors" onClick={() => toggleSort('used')}>
            Расход <ArrowUpDown size={12} />
          </button>
          <button className="col-span-2 flex items-center justify-end gap-1 hover:text-gray-700 transition-colors" onClick={() => toggleSort('filled')}>
            Заправка <ArrowUpDown size={12} />
          </button>
          <button className="col-span-4 flex items-center justify-end gap-1 hover:text-gray-700 transition-colors" onClick={() => toggleSort('left')}>
            Остаток в баке <ArrowUpDown size={12} />
          </button>
        </div>

        <div className="space-y-2">
          {sortedParts.length === 0 && !loading && (
            <p className="text-gray-400 py-8 text-center">Нет данных</p>
          )}
          {sortedParts.map((p) => {
            const info = infoFor(p)
            const pct = info.cap > 0 ? Math.min(1, info.left / info.cap) : 0
            const usedPct = (p.used / maxUsed) * 100
            const color = fillColor(pct)
            const isLow = pct < 0.2 && info.cap > 0
            return (
              <div key={p.id} className="rounded-lg hover:bg-stone-50 transition-all duration-300 hover:shadow-md group border border-gray-100 sm:border-0 sm:hover:bg-stone-50">
                {/* Десктопная строка */}
                <div className="hidden sm:grid sm:grid-cols-12 gap-2 items-center py-3 px-3">
                  <div className="col-span-4 min-w-0">
                    <span className="font-bold truncate block text-sm text-gray-900">{p.label}</span>
                    {p.sublabel && <span className="text-xs text-gray-500 block truncate">{p.sublabel}</span>}
                  </div>
                  <div className="col-span-2">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 rounded-full bg-stone-100 overflow-hidden">
                        <div className="h-full rounded-full transition-all duration-1000 ease-out"
                          style={{ width: `${usedPct}%`, background: `linear-gradient(90deg, ${USED} 0%, ${USED}dd 100%)` }} />
                      </div>
                      <span className="text-sm font-black w-14 text-right" style={{ color: USED }}>{num(p.used)}</span>
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="flex items-center justify-end gap-1.5">
                      <span className="text-sm font-bold" style={{ color: FILLED }}>{num(p.filled)}</span>
                      <span className="text-xs text-gray-400">л</span>
                    </div>
                  </div>
                  <div className="col-span-4">
                    {info.cap > 0 ? (
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2.5 rounded-full bg-stone-100 overflow-hidden">
                          <div className={`h-full rounded-full transition-all duration-1000 ease-out ${isLow ? 'animate-pulse' : ''}`}
                            style={{ width: `${pct * 100}%`, background: `linear-gradient(90deg, ${color} 0%, ${color}dd 100%)` }} />
                        </div>
                        <div className="text-right min-w-[90px]">
                          <div className="text-sm font-black" style={{ color }}>
                            {num(info.left)} <Battery size={12} className="inline mx-1 text-gray-400" /> {num(info.cap)}
                          </div>
                          <div className="text-[10px] text-gray-400">{Math.round(pct * 100)}% бака</div>
                        </div>
                      </div>
                    ) : (
                      <div className="text-right">
                        <span className="text-sm font-bold text-gray-400">{num(info.left)}</span>
                        <span className="text-xs text-gray-400 ml-1">л</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Мобильная карточка */}
                <div className="sm:hidden p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-sm text-gray-900 truncate">{p.label}</div>
                      {p.sublabel && <div className="text-xs text-gray-500 truncate">{p.sublabel}</div>}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs text-gray-400">остаток</div>
                      <div className="text-sm font-black" style={{ color }}>
                        {info.cap > 0 ? `${num(info.left)} из ${num(info.cap)}` : `${num(info.left)} л`}
                      </div>
                      {info.cap > 0 && <div className="text-[10px] text-gray-400">{Math.round(pct * 100)}% бака</div>}
                    </div>
                  </div>

                  {info.cap > 0 && (
                    <div className={`h-2 rounded-full bg-stone-100 overflow-hidden ${isLow ? 'animate-pulse' : ''}`}>
                      <div className="h-full rounded-full transition-all duration-1000 ease-out"
                        style={{ width: `${pct * 100}%`, background: `linear-gradient(90deg, ${color} 0%, ${color}dd 100%)` }} />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div className="bg-stone-50 rounded-lg p-2">
                      <div className="text-[10px] uppercase text-gray-400 font-bold">Расход</div>
                      <div className="text-sm font-black" style={{ color: USED }}>{num(p.used)} л</div>
                    </div>
                    <div className="bg-stone-50 rounded-lg p-2">
                      <div className="text-[10px] uppercase text-gray-400 font-bold">Заправка</div>
                      <div className="text-sm font-bold" style={{ color: FILLED }}>{num(p.filled)} л</div>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Итоговая строка */}
        {sortedParts.length > 0 && (
          <div className="hidden sm:grid sm:grid-cols-12 gap-2 items-center pt-4 mt-3 border-t-2 border-gray-200 px-3">
            <div className="col-span-4 font-black text-base text-gray-900">Итого:</div>
            <div className="col-span-2">
              <div className="flex items-center gap-2">
                <div className="flex-1 h-2.5 rounded-full bg-stone-100 overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-1000 ease-out"
                    style={{ width: `${(totalUsed / Math.max(1, maxUsed)) * 100}%`, background: `linear-gradient(90deg, ${USED} 0%, ${USED}dd 100%)` }} />
                </div>
                <span className="text-sm font-black" style={{ color: USED }}>{num(totalUsed)}</span>
              </div>
            </div>
            <div className="col-span-2 text-right font-black text-lg" style={{ color: FILLED }}>
              {num(totalFilled)} <span className="text-xs font-semibold text-gray-400">л</span>
            </div>
            <div className="col-span-4">
              {totalCap > 0 ? (
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-3 rounded-full bg-stone-100 overflow-hidden">
                    <div className={`h-full rounded-full transition-all duration-1000 ease-out ${totalPct < 0.2 ? 'animate-pulse' : ''}`}
                      style={{ width: `${totalPct * 100}%`, background: `linear-gradient(90deg, ${fillColor(totalPct)} 0%, ${fillColor(totalPct)}dd 100%)` }} />
                  </div>
                  <div className="text-right min-w-[100px]">
                    <div className="text-lg font-black" style={{ color: fillColor(totalPct) }}>
                      {num(totalLeft)} <Battery size={14} className="inline mx-1 text-gray-400" /> {num(totalCap)}
                    </div>
                    <div className="text-xs text-gray-400">{Math.round(totalPct * 100)}% заполнено</div>
                  </div>
                </div>
              ) : (
                <span className="text-sm text-gray-400">—</span>
              )}
            </div>
          </div>
        )}

        {/* Мобильный итог */}
        {sortedParts.length > 0 && (
          <div className="sm:hidden mt-3 pt-3 border-t-2 border-gray-200 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-red-50 rounded-lg p-2">
                <div className="text-[10px] uppercase text-gray-500 font-bold">Всего расход</div>
                <div className="text-lg font-black" style={{ color: USED }}>{num(totalUsed)} л</div>
              </div>
              <div className="bg-emerald-50 rounded-lg p-2">
                <div className="text-[10px] uppercase text-gray-500 font-bold">Всего заправка</div>
                <div className="text-lg font-black" style={{ color: FILLED }}>{num(totalFilled)} л</div>
              </div>
            </div>
            {totalCap > 0 && (
              <div className="bg-blue-50 rounded-lg p-2">
                <div className="text-[10px] uppercase text-gray-500 font-bold">Общий остаток</div>
                <div className="flex items-baseline gap-1">
                  <span className="text-lg font-black" style={{ color: fillColor(totalPct) }}>{num(totalLeft)}</span>
                  <span className="text-sm text-gray-400">из {num(totalCap)} л</span>
                  <span className="text-xs font-semibold ml-auto" style={{ color: fillColor(totalPct) }}>{Math.round(totalPct * 100)}%</span>
                </div>
                <div className={`mt-1.5 h-2 rounded-full bg-white overflow-hidden ${totalPct < 0.2 ? 'animate-pulse' : ''}`}>
                  <div className="h-full rounded-full" style={{ width: `${totalPct * 100}%`, background: fillColor(totalPct) }} />
                </div>
              </div>
            )}
          </div>
        )}

        <p className="text-xs text-gray-400 mt-4 flex items-center gap-2">
          <Gauge size={12} />
          Остаток: <b>текущее количество из ёмкости бака</b> · Цвет: 🟢 &gt;50% · 🟡 20–50% · 🔴 &lt;20% (пульсирует)
        </p>
      </div>
    </div>
  )
}
