import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { format, parseISO, subDays, subWeeks, subYears, startOfYear } from 'date-fns'
import { ru } from 'date-fns/locale'
import { Droplets, Fuel, Truck, Building2, ArrowUpDown, AlertTriangle, Gauge } from 'lucide-react'
import toast from 'react-hot-toast'

type Gran = 'day' | 'week' | 'month' | 'year'
type Row = { bucket: string; filled: number; used: number; trips: number }
type Sum = { period: string; filled: number; used: number; trips: number }
type Part = { id: string; label: string; sublabel: string | null; filled: number; used: number; trips: number }
type LeftInfo = { left: number; cap: number }

const USED = '#e5484d'
const FILLED = '#1fa38a'
const num = (v: number) => Number(v).toLocaleString('ru-RU', { maximumFractionDigits: 1 })
const iso = (d: Date) => format(d, 'yyyy-MM-dd')

const TABS: { id: Gran; label: string }[] = [
  { id: 'day', label: 'Сутки' },
  { id: 'week', label: 'Неделя' },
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

  const [sortKey, setSortKey] = useState<SortKey>('left')
  const [sortDir, setSortDir] = useState<SortDir>('asc')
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
        let tl = 0
        let tc = 0
        ;(d.data as any[]).forEach((row) => {
          const left = Number(row.fuel_left || 0)
          const cap = Number(row.tank_capacity || 0)
          byV[row.vehicle_id] = { left, cap }
          if (row.unit_id) {
            const cur = byU[row.unit_id] || { left: 0, cap: 0 }
            byU[row.unit_id] = { left: cur.left + left, cap: cur.cap + cap }
          }
          tl += left
          tc += cap
        })
        setLeftByVehicle(byV)
        setLeftByUnit(byU)
        setTotalLeft(tl)
        setTotalCap(tc)
      } else {
        setLeftByVehicle({})
        setLeftByUnit({})
        setTotalLeft(0)
        setTotalCap(0)
      }

      setLoading(false)
    })
    return () => { alive = false }
  }, [gran, scopeUnitId, targetUnitIds, from, to])

  const by = (p: string) => summary.find((s) => s.period === p)
  const cards = [
    { p: 'day', label: 'Сегодня', g: 'day' as Gran },
    { p: 'week', label: 'Неделя', g: 'week' as Gran },
    { p: 'month', label: 'Месяц', g: 'month' as Gran },
    { p: 'year', label: 'Год', g: 'year' as Gran },
  ]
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

  const lowFuel = useMemo(() => {
    if (byUnitMode) return []
    return parts
      .map((p) => ({ p, info: leftByVehicle[p.id] }))
      .filter((x) => x.info && x.info.cap > 0 && x.info.left / x.info.cap < 0.2)
      .sort((a, b) => a.info.left / a.info.cap - b.info.left / b.info.cap)
  }, [parts, leftByVehicle, byUnitMode])

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortKey(k); setSortDir(k === 'label' ? 'asc' : 'desc') }
  }

  const totalPct = totalCap > 0 ? totalLeft / totalCap : 0

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Расход и заправка топлива</h1>
          <p className="text-gray-500 mt-1 flex items-center gap-1.5"><Building2 size={16} />{scopeName}</p>
        </div>
        {global && (
          <select className="input sm:max-w-xs" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Подразделение">
            <option value="">Все подразделения</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        )}
      </div>

      {lowFuel.length > 0 && (
        <div className="card !p-4 border-l-4" style={{ borderLeftColor: USED }}>
          <div className="flex items-center gap-2 mb-2 text-sm font-bold" style={{ color: USED }}>
            <AlertTriangle size={16} /> Топливо на исходе (&lt; 20% бака)
          </div>
          <div className="flex flex-wrap gap-2">
            {lowFuel.map(({ p, info }) => {
              const pct = info.left / info.cap
              return (
                <span key={p.id} className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full"
                  style={{ background: `${USED}15`, color: USED }}>
                  <Gauge size={13} /> {p.label} · {num(info.left)} л ({Math.round(pct * 100)}%)
                </span>
              )
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => {
          const s = by(c.p)
          const active = gran === c.g
          return (
            <button key={c.p} onClick={() => setGran(c.g)}
              className={`card !p-4 text-left transition ${active ? 'ring-2 ring-[#8a1c2b] shadow-soft' : 'hover:shadow-soft'}`}>
              <div className="text-xs font-bold uppercase tracking-wide text-gray-400">{c.label}</div>
              <div className="mt-2 flex items-center gap-2" style={{ color: USED }}>
                <Fuel size={16} /><span className="text-2xl font-extrabold">{s ? num(s.used) : '—'}</span><span className="text-sm font-semibold">л</span>
              </div>
              <div className="text-xs text-gray-500">израсходовано</div>
              <div className="mt-1.5 flex items-center gap-2" style={{ color: FILLED }}>
                <Droplets size={16} /><span className="text-lg font-extrabold">{s ? num(s.filled) : '—'}</span><span className="text-sm font-semibold">л</span>
              </div>
              <div className="text-xs text-gray-500">заправлено</div>
            </button>
          )
        })}
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="grid grid-cols-4 gap-1 bg-stone-100 rounded-xl p-1 w-full sm:w-auto">
            {TABS.map((t) => (
              <button key={t.id} onClick={() => setGran(t.id)}
                className={`px-3 py-2 rounded-lg text-sm font-bold transition ${gran === t.id ? 'bg-white shadow-soft text-[#8a1c2b]' : 'text-gray-500'}`}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex gap-4 text-sm font-semibold">
            <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded" style={{ background: USED }} />Расход</span>
            <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded" style={{ background: FILLED }} />Заправка</span>
          </div>
        </div>

        {loading ? (
          <div className="h-48 grid place-items-center text-gray-400">Загрузка…</div>
        ) : (
          <div className="overflow-x-auto -mx-1 px-1">
            <div className="flex items-end gap-2 h-48 pt-6" style={{ minWidth: series.length * 48 }}>
              {series.map((r) => (
                <div key={r.bucket} className="flex-1 min-w-[40px] h-full flex flex-col justify-end">
                  <div className="flex items-end justify-center gap-1 flex-1">
                    {[{ v: r.used, c: USED }, { v: r.filled, c: FILLED }].map((b, i) => (
                      <div key={i} className="flex-1 max-w-[18px] flex flex-col justify-end h-full items-center" title={`${i ? 'Заправлено' : 'Израсходовано'}: ${num(b.v)} л`}>
                        {b.v > 0 && <span className="text-[10px] font-bold text-gray-500 mb-0.5">{num(b.v)}</span>}
                        <div className="w-full rounded-t-md" style={{ height: `${(b.v / maxBar) * 82}%`, minHeight: b.v > 0 ? 3 : 0, background: b.c }} />
                      </div>
                    ))}
                  </div>
                  <div className="text-center text-[11px] font-semibold text-gray-500 mt-1.5 capitalize">{bucketLabel(r.bucket, gran)}</div>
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
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h2 className="font-extrabold text-lg flex items-center gap-2">
            {byUnitMode ? <Building2 size={20} /> : <Truck size={20} />}
            {byUnitMode ? 'По подразделениям' : 'По машинам'}
          </h2>
          {!byUnitMode && (
            <input className="input sm:max-w-xs" placeholder="Поиск по машине…" value={search} onChange={(e) => setSearch(e.target.value)} />
          )}
        </div>

        <div className="grid grid-cols-12 gap-2 items-center mb-2 text-xs font-bold text-gray-400 uppercase tracking-wide px-1 border-b border-gray-100 pb-2">
          <button className="col-span-4 flex items-center gap-1 text-left hover:text-gray-700" onClick={() => toggleSort('label')}>
            {byUnitMode ? 'Подразделение' : 'Машина'} <ArrowUpDown size={12} />
          </button>
          <button className="col-span-2 flex items-center justify-end gap-1 hover:text-gray-700" onClick={() => toggleSort('used')}>
            Расход <ArrowUpDown size={12} />
          </button>
          <button className="col-span-2 flex items-center justify-end gap-1 hover:text-gray-700" onClick={() => toggleSort('filled')}>
            Заправка <ArrowUpDown size={12} />
          </button>
          <button className="col-span-4 flex items-center justify-end gap-1 hover:text-gray-700" onClick={() => toggleSort('left')}>
            Остаток в баке <ArrowUpDown size={12} />
          </button>
        </div>

        <div className="space-y-1">
          {sortedParts.length === 0 && !loading && <p className="text-gray-400 py-4">Нет данных</p>}
          {sortedParts.map((p) => {
            const info = infoFor(p)
            const pct = info.cap > 0 ? Math.min(1, info.left / info.cap) : 0
            const color = fillColor(pct)
            return (
              <div key={p.id} className="grid grid-cols-12 gap-2 items-center py-2.5 border-b border-gray-50 last:border-0 px-1 hover:bg-stone-50 rounded">
                <div className="col-span-4 min-w-0">
                  <span className="font-bold truncate block text-sm">{p.label}</span>
                  {p.sublabel && <span className="text-xs text-gray-400 block truncate">{p.sublabel}</span>}
                </div>
                <div className="col-span-2 text-right text-sm font-bold" style={{ color: USED }}>{num(p.used)}</div>
                <div className="col-span-2 text-right text-sm font-bold" style={{ color: FILLED }}>{num(p.filled)}</div>
                <div className="col-span-4">
                  <div className="flex items-center justify-end gap-2">
                    <div className="flex-1 h-2.5 rounded-full bg-stone-100 overflow-hidden max-w-[140px]">
                      <div className="h-full rounded-full transition-all" style={{ width: `${pct * 100}%`, background: color }} />
                    </div>
                    <span className="text-sm font-extrabold w-24 text-right" style={{ color }}>
                      {num(info.left)}{info.cap > 0 && <span className="text-xs font-semibold text-gray-400"> / {num(info.cap)}</span>}
                    </span>
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {sortedParts.length > 0 && (
          <div className="grid grid-cols-12 gap-2 items-center pt-4 mt-2 border-t-2 border-gray-200 px-1">
            <div className="col-span-4 font-extrabold text-base text-gray-800">Итого остаток:</div>
            <div className="col-span-2"></div>
            <div className="col-span-2"></div>
            <div className="col-span-4 flex items-center justify-end gap-2">
              <div className="flex-1 h-3 rounded-full bg-stone-100 overflow-hidden max-w-[160px]">
                <div className="h-full rounded-full" style={{ width: `${totalPct * 100}%`, background: fillColor(totalPct) }} />
              </div>
              <span className="font-extrabold text-lg" style={{ color: fillColor(totalPct) }}>
                {num(totalLeft)}{totalCap > 0 && <span className="text-sm font-semibold text-gray-400"> / {num(totalCap)} л</span>}
              </span>
            </div>
          </div>
        )}

        <p className="text-xs text-gray-400 mt-4">Остаток показан относительно ёмкости бака. Цвет: зелёный &gt;50%, янтарный 20–50%, красный &lt;20%.</p>
      </div>
    </div>
  )
}
