import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { format, parseISO, subDays, subWeeks, subYears, startOfYear } from 'date-fns'
import { ru } from 'date-fns/locale'
import { Droplets, Fuel, Truck, Building2 } from 'lucide-react'
import toast from 'react-hot-toast'

type Gran = 'day' | 'week' | 'month' | 'year'
type Row = { bucket: string; diesel_used: number; petrol_used: number; trips: number }
type Sum = { period: string; diesel_used: number; petrol_used: number; diesel_filled: number; petrol_filled: number; trips: number }
type Part = { id: string; label: string; sublabel: string | null; diesel_used: number; petrol_used: number; diesel_filled: number; petrol_filled: number; trips: number }

const DIESEL = '#8a1c2b' // Темно-красный для ДТ
const PETROL = '#1fa38a' // Зеленый для Бензина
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
  
  const maxBar = Math.max(1, ...series.map((r) => Math.max(r.diesel_used, r.petrol_used)))
  const maxPart = Math.max(1, ...parts.map((r) => Math.max(r.diesel_used, r.petrol_used)))
  
  const scopeName = global
    ? (units.find((x) => x.id === unit)?.name ?? 'Все подразделения')
    : (profile?.unit?.name ?? 'Моё подразделение')

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Расход и заправка топлива</h1>
          <p className="text-gray-500 mt-1 flex items-center gap-1.5"><Building2 size={16} />{scopeName}</p>
          {!global && <p className="text-xs text-gray-400 mt-1">Показаны данные вашего подразделения.</p>}
        </div>
        {global && (
          <select className="input sm:max-w-xs" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Подразделение">
            <option value="">Все подразделения</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        )}
      </div>

      {/* ВЕРХНИЕ КАРТОЧКИ: ТОЛЬКО ДТ и БЕНЗИН */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => {
          const s = by(c.p)
          return (
            <div key={c.p} className="card !p-4 flex flex-col justify-between">
              <div className="text-xs font-bold uppercase tracking-wide text-gray-400 mb-3">{c.label}</div>
              
              <div className="space-y-4">
                {/* ДТ */}
                <div>
                  <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Дизель (ДТ)</div>
                  <div className="flex items-baseline gap-1" style={{ color: DIESEL }}>
                    <span className="text-3xl font-extrabold">{s ? num(s.diesel_used) : '0.00'}</span>
                    <span className="text-sm font-semibold">л</span>
                  </div>
                  <div className="text-[10px] text-gray-400 mt-0.5">Заправлено: {s ? num(s.diesel_filled) : '0.00'} л</div>
                </div>

                {/* Бензин */}
                <div>
                  <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Бензин</div>
                  <div className="flex items-baseline gap-1" style={{ color: PETROL }}>
                    <span className="text-3xl font-extrabold">{s ? num(s.petrol_used) : '0.00'}</span>
                    <span className="text-sm font-semibold">л</span>
                  </div>
                  <div className="text-[10px] text-gray-400 mt-0.5">Заправлено: {s ? num(s.petrol_filled) : '0.00'} л</div>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* ГРАФИК */}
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
            <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded" style={{ background: DIESEL }} />Дизель</span>
            <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded" style={{ background: PETROL }} />Бензин</span>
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
                    {[{ v: r.diesel_used, c: DIESEL }, { v: r.petrol_used, c: PETROL }].map((b, i) => (
                      <div key={i} className="flex-1 max-w-[20px] flex flex-col justify-end h-full items-center" title={`${i ? 'Бензин' : 'Дизель'}: ${num(b.v)} л`}>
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
      </div>

      {/* СПИСОК ПОДРАЗДЕЛЕНИЙ (ТОЛЬКО В ЭКСПЛУАТАЦИИ) */}
      <div className="card">
        <h2 className="font-extrabold text-lg mb-4 flex items-center gap-2">
          {global && !unit ? <Building2 size={20} /> : <Truck size={20} />}
          {global && !unit ? 'По подразделениям (В эксплуатации)' : 'По машинам (В эксплуатации)'}
        </h2>
        <div className="space-y-4">
          {parts.length === 0 && !loading && <p className="text-gray-400">Нет данных</p>}
          {parts.map((p) => (
            <div key={p.id}>
              <div className="flex items-baseline justify-between gap-3 mb-1">
                <div className="min-w-0">
                  <span className="font-bold">{p.label}</span>
                  {p.sublabel && <span className="text-sm text-gray-400 ml-2">{p.sublabel}</span>}
                </div>
                <div className="text-sm font-bold whitespace-nowrap flex gap-3">
                  <span style={{ color: DIESEL }}>ДТ: {num(p.diesel_used)}</span>
                  <span style={{ color: PETROL }}>Б: {num(p.petrol_used)}</span>
                </div>
              </div>
              <div className="space-y-1 mt-1">
                <div className="h-1.5 rounded-full bg-stone-100"><div className="h-1.5 rounded-full" style={{ width: `${(p.diesel_used / maxPart) * 100}%`, background: DIESEL }} /></div>
                <div className="h-1.5 rounded-full bg-stone-100"><div className="h-1.5 rounded-full" style={{ width: `${(p.petrol_used / maxPart) * 100}%`, background: PETROL }} /></div>
              </div>
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-400 mt-4">Показаны только автомобили в эксплуатации. Период соответствует выбранному на графике.</p>
      </div>
    </div>
  )
}