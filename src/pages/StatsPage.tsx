import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { format, parseISO, subDays, subWeeks, subYears, startOfYear, eachDayOfInterval, eachWeekOfInterval, eachMonthOfInterval, eachYearOfInterval } from 'date-fns'
import { ru } from 'date-fns/locale'
import { Truck, Building2, Activity, ChevronDown } from 'lucide-react'
import toast from 'react-hot-toast'

type Gran = 'day' | 'week' | 'month' | 'year'
type Row = { bucket: string; diesel_used: number; petrol_used: number; trips: number }
type Sum = { period: string; diesel_used: number; petrol_used: number; diesel_filled: number; petrol_filled: number; trips: number }
type Part = { id: string; label: string; sublabel: string | null; diesel_used: number; petrol_used: number; diesel_filled: number; petrol_filled: number; trips: number }

const DIESEL = '#8a1c2b'
const PETROL = '#1fa38a'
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

// Вспомогательный компонент для мини-бара
function MiniBar({ value, max, color }: { value: number, max: number, color: string }) {
  const percent = Math.min(100, Math.max(0, (value / max) * 100))
  return (
    <div className="w-full h-1.5 bg-gray-100 rounded-full mt-1 overflow-hidden">
      <div className="h-full rounded-full" style={{ width: `${percent}%`, backgroundColor: color }} />
    </div>
  )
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
      
      const rawSeries = (b.data as Row[]) ?? []
      let filledSeries: Row[] = []
      
      try {
        if (gran === 'day') {
          const days = eachDayOfInterval({ start: from, end: to })
          filledSeries = days.map(d => {
            const dateStr = iso(d)
            return rawSeries.find(r => r.bucket === dateStr) || { bucket: dateStr, diesel_used: 0, petrol_used: 0, trips: 0 }
          })
        } else if (gran === 'week') {
           const weeks = eachWeekOfInterval({ start: from, end: to }, { weekStartsOn: 1 })
           filledSeries = weeks.map(d => {
             const dateStr = iso(d)
             return rawSeries.find(r => r.bucket === dateStr) || { bucket: dateStr, diesel_used: 0, petrol_used: 0, trips: 0 }
           })
        } else if (gran === 'month') {
           const months = eachMonthOfInterval({ start: from, end: to })
           filledSeries = months.map(d => {
             const dateStr = iso(d)
             return rawSeries.find(r => r.bucket === dateStr) || { bucket: dateStr, diesel_used: 0, petrol_used: 0, trips: 0 }
           })
        } else {
           const years = eachYearOfInterval({ start: from, end: to })
           filledSeries = years.map(d => {
             const dateStr = iso(d)
             return rawSeries.find(r => r.bucket === dateStr) || { bucket: dateStr, diesel_used: 0, petrol_used: 0, trips: 0 }
           })
        }
      } catch (e) { filledSeries = rawSeries }

      setSeries(filledSeries)
      setParts((c.data as Part[]) ?? [])
      setLoading(false)
    })
    return () => { alive = false }
  }, [gran, scopeUnitId, from, to])

  const by = (p: string) => summary.find((s) => s.period === p)
  const cards = [
    { p: 'day', label: 'СЕГОДНЯ' }, { p: 'week', label: 'НЕДЕЛЯ' },
    { p: 'month', label: 'МЕСЯЦ' }, { p: 'year', label: 'ГОД' },
  ]
  
  const maxDiesel = Math.max(1, ...parts.map((r) => r.diesel_used))
  const maxPetrol = Math.max(1, ...parts.map((r) => r.petrol_used))
  const maxBar = Math.max(1, ...series.map(x => Math.max(x.diesel_used, x.petrol_used)))
  
  const scopeName = global
    ? (units.find((x) => x.id === unit)?.name ?? 'Все подразделения')
    : (profile?.unit?.name ?? 'Моё подразделение')

  return (
    <div className="space-y-4 max-w-[1600px] mx-auto pb-10 bg-[#f4f5f7] min-h-screen p-4 sm:p-6">
      {/* Шапка */}
      <div className="flex flex-wrap items-end justify-between gap-3 mb-2">
        <div>
          <h1 className="text-2xl font-extrabold text-[#8a1c2b]">Расход и заправка топлива</h1>
          <p className="text-gray-500 text-sm mt-1 flex items-center gap-1.5"><Building2 size={14} />{scopeName}</p>
        </div>
        <div className="flex gap-3">
          {global && (
            <select className="input sm:max-w-xs bg-white border-gray-300 text-sm rounded-lg shadow-sm" value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="">Все подразделения</option>
              {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}
        </div>
      </div>

      {/* ВЕРХНИЕ КАРТОЧКИ */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => {
          const s = by(c.p)
          return (
            <div key={c.p} className="bg-white rounded-xl p-4 shadow-sm border border-gray-200">
              <div className="flex items-center gap-2 mb-3">
                <span className="w-2 h-2 rounded-full bg-[#8a1c2b]"></span>
                <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{c.label}</div>
              </div>
              
              <div className="space-y-3">
                {/* ДТ */}
                <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
                  <div className="text-[10px] font-bold text-gray-500 uppercase">Дизель</div>
                  <div className="text-[10px] text-gray-400">Заправлено: {s ? num(s.diesel_filled) : '0'} л</div>
                  <div className="flex items-baseline gap-1" style={{ color: DIESEL }}>
                    <span className="text-2xl font-extrabold">{s ? num(s.diesel_used) : '0'}</span>
                    <span className="text-xs font-semibold">л</span>
                  </div>
                  <div className="w-full">
                    <MiniBar value={s?.diesel_used || 0} max={Math.max(s?.diesel_used || 0, s?.petrol_used || 0)} color={DIESEL} />
                  </div>
                </div>
                {/* Бензин */}
                <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
                  <div className="text-[10px] font-bold text-gray-500 uppercase">Бензин</div>
                  <div className="text-[10px] text-gray-400">Заправлено: {s ? num(s.petrol_filled) : '0'} л</div>
                  <div className="flex items-baseline gap-1" style={{ color: PETROL }}>
                    <span className="text-2xl font-extrabold">{s ? num(s.petrol_used) : '0'}</span>
                    <span className="text-xs font-semibold">л</span>
                  </div>
                  <div className="w-full">
                    <MiniBar value={s?.petrol_used || 0} max={Math.max(s?.diesel_used || 0, s?.petrol_used || 0)} color={PETROL} />
                  </div>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* ГРАФИК И ОПЕРАТИВКА */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        
        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-200 lg:col-span-2 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div className="font-bold text-gray-800 text-sm">Динамика расхода и заправка</div>
            <div className="flex bg-gray-100 rounded-lg p-1">
              {TABS.map((t) => (
                <button key={t.id} onClick={() => setGran(t.id)}
                  className={`px-3 py-1.5 rounded-md text-[11px] font-bold transition ${gran === t.id ? 'bg-white shadow-sm text-gray-800' : 'text-gray-500 hover:text-gray-700'}`}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
             <div className="flex-1 grid place-items-center text-gray-400 text-sm">Загрузка…</div>
          ) : (
            <div className="flex-1 relative min-h-[250px]">
              <div className="absolute inset-0 flex flex-col justify-between text-xs text-gray-400 pb-6">
                <div className="border-b border-gray-100 w-full flex-1 flex items-end pb-1"></div>
                <div className="border-b border-gray-100 w-full flex-1 flex items-end pb-1"></div>
                <div className="border-b border-gray-100 w-full flex-1 flex items-end pb-1"></div>
                <div className="border-b border-gray-100 w-full flex-1 flex items-end pb-1"></div>
              </div>
              
              <div className="absolute inset-0 flex items-end pb-6 px-1 overflow-x-auto gap-2">
                {series.map((r) => {
                  const hasData = r.diesel_used > 0 || r.petrol_used > 0;
                  return (
                  <div key={r.bucket} className="flex-1 min-w-[20px] h-full flex flex-col justify-end items-center group relative">
                    <div className="flex items-end justify-center gap-0.5 w-full flex-1">
                      <div className="flex-1 max-w-[12px] bg-[#8a1c2b] rounded-t-sm transition-all relative group-hover:opacity-80" style={{ height: `${Math.max(2, (r.diesel_used / maxBar) * 100)}%` }}>
                         {hasData && <div className="absolute -top-6 left-1/2 -translate-x-1/2 bg-gray-800 text-white text-[10px] py-0.5 px-1.5 rounded opacity-0 group-hover:opacity-100 whitespace-nowrap z-10 pointer-events-none">{num(r.diesel_used)}</div>}
                      </div>
                      <div className="flex-1 max-w-[12px] bg-[#1fa38a] rounded-t-sm transition-all relative group-hover:opacity-80" style={{ height: `${Math.max(2, (r.petrol_used / maxBar) * 100)}%` }}>
                         {hasData && <div className="absolute -top-6 left-1/2 -translate-x-1/2 bg-gray-800 text-white text-[10px] py-0.5 px-1.5 rounded opacity-0 group-hover:opacity-100 whitespace-nowrap z-10 pointer-events-none">{num(r.petrol_used)}</div>}
                      </div>
                    </div>
                    <div className="text-[10px] text-gray-400 mt-2 rotate-0 whitespace-nowrap">{bucketLabel(r.bucket, gran)}</div>
                  </div>
                )})}
              </div>
            </div>
          )}
          
          <div className="flex justify-between items-center mt-4 pt-3 border-t border-gray-100">
             <div className="flex gap-4 text-[11px] font-semibold">
                <span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-full" style={{ background: DIESEL }} />Дизель</span>
                <span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-full" style={{ background: PETROL }} />Бензин</span>
             </div>
             <div className="text-[11px] text-gray-500">
               За период: израсходовано <strong className="text-gray-800">{num(series.reduce((s, r) => s + r.diesel_used + r.petrol_used, 0))} л</strong>
             </div>
          </div>
        </div>

        {/* Оперативная информация */}
        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-200 flex flex-col h-[400px]">
          <h3 className="font-bold text-gray-800 text-sm flex items-center gap-2 mb-4 border-b border-gray-100 pb-2">
            <Activity size={16} className="text-gray-500" /> Оперативная информация
          </h3>
          <div className="flex-1 overflow-y-auto space-y-4 pr-2 custom-scrollbar">
            {parts.map((p) => (
              <div key={p.id} className="border-b border-gray-50 pb-3 last:border-0">
                 <div className="flex justify-between items-center mb-1">
                    <span className="text-xs font-bold text-gray-800">{p.label}</span>
                    <span className="text-[10px] text-gray-400">{p.trips} выездов</span>
                 </div>
                 
                 <div className="space-y-2">
                    {p.diesel_used > 0 && (
                      <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
                        <span className="flex items-center gap-1.5 text-[10px] text-gray-500"><i className="w-1.5 h-1.5 rounded-full" style={{ background: DIESEL }}/>Дизель</span>
                        <span className="text-[10px] font-bold text-right" style={{ color: DIESEL }}>{num(p.diesel_used)} л</span>
                        <MiniBar value={p.diesel_used} max={maxDiesel} color={DIESEL} />
                        <span className="text-[9px] text-gray-400 text-right">{num(p.diesel_filled)} л</span>
                      </div>
                    )}
                    {p.petrol_used > 0 && (
                      <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
                        <span className="flex items-center gap-1.5 text-[10px] text-gray-500"><i className="w-1.5 h-1.5 rounded-full" style={{ background: PETROL }}/>Бензин</span>
                        <span className="text-[10px] font-bold text-right" style={{ color: PETROL }}>{num(p.petrol_used)} л</span>
                        <MiniBar value={p.petrol_used} max={maxPetrol} color={PETROL} />
                        <span className="text-[9px] text-gray-400 text-right">{num(p.petrol_filled)} л</span>
                      </div>
                    )}
                 </div>
              </div>
            ))}
          </div>
          <div className="mt-2 pt-2 border-t border-gray-100 text-[10px] text-gray-400 text-center flex items-center justify-center gap-1 cursor-pointer hover:text-gray-600">
            Показать все <ChevronDown size={12} />
          </div>
        </div>

      </div>

      {/* ТАБЛИЦА */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="p-4 border-b border-gray-200 flex items-center justify-between bg-white">
          <h2 className="font-bold text-gray-800 text-sm flex items-center gap-2">
            {global && !unit ? <Building2 size={16} /> : <Truck size={16} />}
            {global && !unit ? 'По подразделениям' : 'По машинам'} <span className="font-normal text-gray-400">(В эксплуатации)</span>
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#fcfcfc] text-gray-500 font-semibold text-[10px] uppercase tracking-wider border-b border-gray-200">
              <tr>
                <th className="px-4 py-3">Подразделение</th>
                <th className="px-4 py-3 text-right">Расход (л)</th>
                <th className="px-4 py-3 text-right">Заправка (л)</th>
                <th className="px-4 py-3 text-right">Остаток (л)</th>
                <th className="px-4 py-3 text-right">Выездов</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {parts.map((p) => (
                <tr key={p.id} className="hover:bg-gray-50/50 transition">
                  <td className="px-4 py-3 font-medium text-xs text-gray-800">{p.label}</td>
                  
                  {/* Расход */}
                  <td className="px-4 py-3 text-right">
                    <div className="flex flex-col gap-1 items-end">
                      {p.diesel_used > 0 && <span className="text-xs font-bold" style={{ color: DIESEL }}>{num(p.diesel_used)}</span>}
                      {p.petrol_used > 0 && <span className="text-xs font-bold" style={{ color: PETROL }}>{num(p.petrol_used)}</span>}
                      {p.diesel_used === 0 && p.petrol_used === 0 && <span className="text-xs text-gray-400">—</span>}
                    </div>
                  </td>

                  {/* Заправка */}
                  <td className="px-4 py-3 text-right">
                    <div className="flex flex-col gap-1 items-end">
                      {p.diesel_filled > 0 && <span className="text-xs font-semibold text-gray-700">{num(p.diesel_filled)}</span>}
                      {p.petrol_filled > 0 && <span className="text-xs font-semibold text-gray-700">{num(p.petrol_filled)}</span>}
                      {p.diesel_filled === 0 && p.petrol_filled === 0 && <span className="text-xs text-gray-400">—</span>}
                    </div>
                  </td>

                  {/* Остаток (заглушка, т.к. в этой агрегации он не считается, но колонка нужна по дизайну) */}
                  <td className="px-4 py-3 text-right text-xs text-gray-400">
                     —
                  </td>

                  <td className="px-4 py-3 text-right text-xs text-gray-500">{p.trips}</td>
                </tr>
              ))}
              {parts.length === 0 && !loading && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-gray-400">Нет данных</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
