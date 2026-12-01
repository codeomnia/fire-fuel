import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { format, parseISO, subDays, subWeeks, subYears, startOfYear } from 'date-fns'
import { ru } from 'date-fns/locale'
import { Droplets, Fuel, Truck, Building2 } from 'lucide-react'
import toast from 'react-hot-toast'

type Gran = 'day' | 'week' | 'month' | 'year'
type Row = { bucket: string; filled: number; used: number; trips: number }
type Sum = { period: string; filled: number; used: number; trips: number }
type Part = { id: string; label: string; sublabel: string | null; filled: number; used: number; trips: number }

const USED = '#e5484d'
const FILLED = '#1fa38a'
const num = (v: number) => Number(v).toLocaleString('ru-RU', { maximumFractionDigits: 2 })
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

export default function StatsPage() {
  const { profile } = useAuth()
  const global = profile?.role === 'admin' || profile?.role === 'upo_chief'
  const [gran, setGran] = useState<Gran>('day')
  const [unit, setUnit] = useState('')
  const [units, setUnits] = useState<{ id: string; name: string }[]>([])
  const [summary, setSummary] = useState<Sum[]>([])
  const [series, setSeries] = useState<Row[]>([])
  const [parts, setParts] = useState<Part[]>([])
  const [loading, setLoading] = useState(true)
  const [from, to] = useMemo(() => range(gran), [gran])

  // Водитель (и любой не-global) видит только своё подразделение.
  const scopeUnitId = global ? (unit || null) : (profile?.unit_id ?? null)

  useEffect(() => {
    if (global) supabase.from('units').select('id, name').eq('is_active', true).order('name').then(({ data }) => setUnits(data ?? []))
  }, [global])

  useEffect(() => {
    let alive = true
    setLoading(true)
    Promise.all([
      supabase.rpc('fuel_stats_summary', { p_unit: scopeUnitId }),
      supabase.rpc('fuel_stats_series', { p_gran: gran, p_from: iso(from), p_to: iso(to), p_unit: scopeUnitId }),
      supabase.rpc('fuel_stats_breakdown', { p_from: iso(from), p_to: iso(to), p_unit: scopeUnitId }),
    ]).then(([a, b, c]) => {
      if (!alive) return
      const err = a.error || b.error || c.error
      if (err) toast.error(err.message)
      setSummary((a.data as Sum[]) ?? [])
      setSeries((b.data as Row[]) ?? [])
      setParts((c.data as Part[]) ?? [])
      setLoading(false)
    })
    return () => { alive = false }
  }, [gran, scopeUnitId, from, to])

  const by = (p: string) => summary.find((s) => s.period === p)
  const cards = [
    { p: 'day', label: 'Сегодня' }, { p: 'week', label: 'Неделя' },
    { p: 'month', label: 'Месяц' }, { p: 'year', label: 'Год' },
  ]
  const maxBar = Math.max(1, ...series.map((r) => Math.max(r.used, r.filled)))
  const totalUsed = series.reduce((s, r) => s + Number(r.used), 0)
  const totalFilled = series.reduce((s, r) => s + Number(r.filled), 0)
  const maxPart = Math.max(1, ...parts.map((r) => Math.max(r.used, r.filled)))
  const scopeName = global
    ? (units.find((x) => x.id === unit)?.name ?? 'Все подразделения')
    : (profile?.unit?.name ?? 'Моё подразделение')

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Расход и заправка топлива</h1>
          <p className="text-gray-500 mt-1 flex items-center gap-1.5"><Building2 size={16} />{scopeName}</p>
          {!global && (
            <p className="text-xs text-gray-400 mt-1">
              Показаны данные вашего подразделения.
            </p>
          )}
        </div>
        {global && (
          <select className="input sm:max-w-xs" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Подразделение">
            <option value="">Все подразделения</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => {
          const s = by(c.p)
          return (
            <div key={c.p} className="card !p-4">
              <div className="text-xs font-bold uppercase tracking-wide text-gray-400">{c.label}</div>
              <div className="mt-2 flex items-center gap-2" style={{ color: USED }}>
                <Fuel size={18} /><span className="text-2xl font-extrabold">{s ? num(s.used) : '—'}</span><span className="text-sm font-semibold">л</span>
              </div>
              <div className="text-xs text-gray-500">израсходовано</div>
              <div className="mt-2 flex items-center gap-2" style={{ color: FILLED }}>
                <Droplets size={18} /><span className="text-xl font-extrabold">{s ? num(s.filled) : '—'}</span><span className="text-sm font-semibold">л</span>
              </div>
              <div className="text-xs text-gray-500">заправлено</div>
            </div>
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
          <div className="h-56 grid place-items-center text-gray-400">Загрузка…</div>
        ) : (
          <div className="overflow-x-auto -mx-1 px-1">
            <div className="flex items-end gap-2 h-56 pt-6" style={{ minWidth: series.length * 52 }}>
              {series.map((r) => (
                <div key={r.bucket} className="flex-1 min-w-[44px] h-full flex flex-col justify-end">
                  <div className="flex items-end justify-center gap-1 flex-1">
                    {[{ v: r.used, c: USED }, { v: r.filled, c: FILLED }].map((b, i) => (
                      <div key={i} className="flex-1 max-w-[20px] flex flex-col justify-end h-full items-center" title={`${i ? 'Заправлено' : 'Израсходовано'}: ${num(b.v)} л`}>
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
        <h2 className="font-extrabold text-lg mb-4 flex items-center gap-2">
          {global && !unit ? <Building2 size={20} /> : <Truck size={20} />}
          {global && !unit ? 'По подразделениям' : 'По машинам'}
        </h2>
        <div className="space-y-4">
          {parts.length === 0 && !loading && <p className="text-gray-400">Нет данных</p>}
          {parts.map((p) => (
            <div key={p.id}>
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0">
                  <span className="font-bold">{p.label}</span>
                  {p.sublabel && <span className="text-sm text-gray-400 ml-2">{p.sublabel}</span>}
                </div>
                <div className="text-sm font-bold whitespace-nowrap">
                  <span style={{ color: USED }}>{num(p.used)}</span>
                  <span className="text-gray-300"> / </span>
                  <span style={{ color: FILLED }}>{num(p.filled)}</span> л
                </div>
              </div>
              <div className="mt-1.5 space-y-1">
                <div className="h-2 rounded-full bg-stone-100"><div className="h-2 rounded-full" style={{ width: `${(p.used / maxPart) * 100}%`, background: USED }} /></div>
                <div className="h-2 rounded-full bg-stone-100"><div className="h-2 rounded-full" style={{ width: `${(p.filled / maxPart) * 100}%`, background: FILLED }} /></div>
              </div>
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-400 mt-4">Красная полоса: израсходовано, зелёная: заправлено. Период тот же, что на графике.</p>
      </div>
    </div>
  )
}