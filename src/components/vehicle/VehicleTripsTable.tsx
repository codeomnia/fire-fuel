import { useEffect, useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import type { VehicleCardTrip } from '@/types/database'
import { fmtDate, fmtNum } from '@/lib/vehicleCard'
import { usePrecision } from '@/hooks/usePrecision'

type Props = {
  trips: VehicleCardTrip[]
  canEdit: (trip: VehicleCardTrip) => boolean
  canDelete: (trip: VehicleCardTrip) => boolean
  editingId: string | null
  justSavedId: string | null
  onEdit: (trip: VehicleCardTrip) => void
  onDelete: (trip: VehicleCardTrip) => void
}

function tripKind(description: string): { label: string; cls: string } {
  const d = (description || '').toLowerCase()
  if (d.startsWith('смена')) return { label: 'Смена', cls: 'bg-sky-100 text-sky-700 dark:bg-[#16303a] dark:text-[#7dd3fc]' }
  if (d.startsWith('пожар')) return { label: 'Пожар', cls: 'bg-red-100 text-red-700 dark:bg-[#3a1515] dark:text-[#fca5a5]' }
  if (d.startsWith('пту')) return { label: 'ПТУ', cls: 'bg-violet-100 text-violet-700 dark:bg-[#2a2340] dark:text-[#c4b5fd]' }
  if (d.startsWith('занятие')) return { label: 'Занятия', cls: 'bg-amber-100 text-amber-700 dark:bg-[#3a2a12] dark:text-[#fcd34d]' }
  if (d.startsWith('птз')) return { label: 'ПТЗ', cls: 'bg-emerald-100 text-emerald-700 dark:bg-[#123328] dark:text-[#6ee7b7]' }
  return { label: 'Прочее', cls: 'bg-gray-100 text-gray-600 dark:bg-[#2b2521] dark:text-[#b3a49e]' }
}

const th = '!px-2 py-2.5 text-[11px] font-bold uppercase tracking-wide text-gray-600 dark:text-[#d6cbc6] border-b-2 border-gray-300 dark:border-gray-600'
const td = '!px-2 py-2.5 text-xs whitespace-nowrap tabular-nums border-b border-gray-200 dark:border-gray-700'

export default function VehicleTripsTable({ trips, canEdit, canDelete, editingId, justSavedId, onEdit, onDelete }: Props) {
  const { decimals } = usePrecision()
  const [flashId, setFlashId] = useState<string | null>(null)

  useEffect(() => {
    if (justSavedId) {
      setFlashId(justSavedId)
      const t = setTimeout(() => setFlashId(null), 1600)
      return () => clearTimeout(t)
    }
  }, [justSavedId])

  const fmt = (v: number | null | undefined, d?: number) => fmtNum(Number(v ?? 0), d ?? decimals)

  const totals = trips.reduce((acc, t) => {
    acc.km += Number(t.distance ?? 0)
    acc.pump += Number(t.pump_min ?? 0)
    acc.noPump += Number(t.no_pump_min ?? 0)
    acc.shift += Number(t.shift_duty_min ?? 0)
    // Как в строке «Итого» эксплуатационной карточки: сумма точных значений
    // строк без промежуточного округления.
    acc.filled += Number(t.fuel_filled ?? 0)
    acc.used += Number(t.fuel_used ?? 0)
    return acc
  }, { km: 0, pump: 0, noPump: 0, shift: 0, filled: 0, used: 0 })
  const last = trips.length > 0 ? trips[trips.length - 1] : null

  const rowState = (t: VehicleCardTrip) => {
    if (flashId === t.id) return 'trip-flash'
    if (editingId === t.id) return 'trip-editing'
    return ''
  }

  return (
    <div className="card p-0 overflow-hidden">
      <style>{`
        @keyframes tripRowIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes tripFlash { 0% { background: rgba(16,185,129,.28); } 60% { background: rgba(16,185,129,.14); } 100% { background: transparent; } }
        @keyframes tripEditGlow { 0%,100% { box-shadow: inset 3px 0 0 0 #8a1c2b; } 50% { box-shadow: inset 3px 0 0 0 #b8272f; } }
        .trip-row-in { animation: tripRowIn .45s cubic-bezier(.22,1,.36,1) both; }
        .trip-flash { animation: tripFlash 1.6s ease-out both; }
        .trip-editing { animation: tripEditGlow 1.4s ease-in-out infinite; background: rgba(138,28,43,.06); }
        .trip-hoverable { transition: background .18s ease; }
        .trip-hoverable:hover { background: rgba(138,28,43,.05); }
        .dark .trip-hoverable:hover { background: rgba(184,39,47,.10); }
        .dark .trip-editing { background: rgba(184,39,47,.12); }
        .dark .trip-flash { animation-name: tripFlashDark; }
        @keyframes tripFlashDark { 0% { background: rgba(16,185,129,.32); } 60% { background: rgba(16,185,129,.16); } 100% { background: transparent; } }
      `}</style>

      <div className="border-b-2 border-gray-300 dark:border-gray-600 px-4 py-3">
        <h3 className="font-semibold text-gray-800 dark:text-[#f1e9e5]">Выезды за месяц ({trips.length})</h3>
        <p className="text-xs text-gray-500 dark:text-[#b3a49e]">Клик по строке — редактирование. Итоги закреплены внизу.</p>
      </div>

      {trips.length === 0 ? (
        <div className="py-12 text-center text-gray-500 dark:text-[#9b8c86]">
          За выбранный месяц выездов пока нет.
        </div>
      ) : (
        <>
          {/* МОБИЛЬНЫЕ КАРТОЧКИ */}
          <div className="divide-y divide-gray-200 dark:divide-gray-700 lg:hidden">
            {trips.map((t, i) => {
              const kind = tripKind(t.work_description)
              return (
                <div
                  key={t.id}
                  onClick={() => canEdit(t) && onEdit(t)}
                  className={`trip-row-in trip-hoverable cursor-pointer space-y-2.5 p-4 ${rowState(t)}`}
                  style={{ animationDelay: `${i * 40}ms` }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-gray-400 dark:text-[#9b8c86]">№ {i + 1}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${kind.cls}`}>{kind.label}</span>
                    </div>
                    <span className="text-sm font-semibold text-gray-600 dark:text-[#c9bbb5]">{fmtDate(t.trip_date)}</span>
                    <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                      {canEdit(t) && (
                        <button type="button" onClick={() => onEdit(t)} className="grid h-9 w-9 place-items-center rounded-lg bg-gray-100 text-gray-700 dark:bg-[#2b2521] dark:text-[#ded2cc]">
                          <Pencil size={14} />
                        </button>
                      )}
                      {canDelete(t) && (
                        <button type="button" onClick={() => onDelete(t)} className="grid h-9 w-9 place-items-center rounded-lg bg-red-50 text-red-600 dark:bg-[#3a1918] dark:text-[#ffa294]">
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-sm leading-snug text-gray-700 dark:text-[#ded2cc]">{t.work_description}</p>
                  <div className="grid grid-cols-4 gap-2 text-center tabular-nums">
                    <div className="rounded-lg bg-gray-100 px-2 py-1.5 dark:bg-[#2b2521]">
                      <div className="text-xs font-bold text-gray-800 dark:text-[#f1e9e5]">{fmt(t.distance, 0)}</div>
                      <div className="text-[9px] font-semibold uppercase text-gray-500 dark:text-[#9b8c86]">км</div>
                    </div>
                    <div className="rounded-lg bg-primary-50 px-2 py-1.5 dark:bg-[#3a1918]">
                      <div className="text-xs font-bold text-primary-700 dark:text-[#ffa294]">{fmt(t.fuel_used)}</div>
                      <div className="text-[9px] font-semibold uppercase text-gray-500 dark:text-[#9b8c86]">расход</div>
                    </div>
                    <div className="rounded-lg bg-[#8a1c2b] px-2 py-1.5">
                      <div className="text-xs font-bold text-white">{fmt(t.fuel_left)}</div>
                      <div className="text-[9px] font-semibold uppercase text-white/80">остаток</div>
                    </div>
                    <div className="rounded-lg bg-gray-100 px-2 py-1.5 dark:bg-[#2b2521]">
                      <div className="text-xs font-bold text-gray-800 dark:text-[#f1e9e5]">{fmt(t.odometer, 0)}</div>
                      <div className="text-[9px] font-semibold uppercase text-gray-500 dark:text-[#9b8c86]">спид.</div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* ДЕСКТОПНАЯ ТАБЛИЦА */}
          <div className="hidden lg:block">
            <table className="table-bordered w-full table-fixed text-sm">
              <thead className="bg-gray-100 dark:bg-[#2a2421]">
                <tr>
                  <th className={`${th} w-[44px] text-center`}>№</th>
                  <th className={`${th} w-[92px] text-center`}>Дата</th>
                  <th className={`${th} w-[110px] text-center`}>Характер</th>
                  <th className={`${th} text-left`}>Место работы / описание</th>
                  <th className={`${th} w-[64px] text-center`}>Км</th>
                  <th className={`${th} hidden w-[58px] text-center xl:table-cell`}>Насос</th>
                  <th className={`${th} hidden w-[66px] text-center xl:table-cell`}>Без нас.</th>
                  <th className={`${th} hidden w-[62px] text-center xl:table-cell`}>Смена</th>
                  <th className={`${th} w-[92px] text-center`}>Спидометр</th>
                  <th className={`${th} w-[80px] text-center`}>Заправл.</th>
                  <th className={`${th} w-[78px] text-center`}>Расход</th>
                  <th className={`${th} w-[92px] text-center`}>Остаток</th>
                  <th className={`${th} w-[72px] text-center`}>Действия</th>
                </tr>
              </thead>
              <tbody>
                {trips.map((t, i) => {
                  const kind = tripKind(t.work_description)
                  const zebra = i % 2 === 1 ? 'bg-gray-50/60 dark:bg-[#221d1a]' : 'bg-white dark:bg-transparent'
                  const leftNeg = Number(t.fuel_left ?? 0) < 0
                  return (
                    <tr
                      key={t.id}
                      onClick={() => canEdit(t) && onEdit(t)}
                      title="Клик для редактирования"
                      className={`trip-row-in trip-hoverable cursor-pointer ${zebra} ${rowState(t)}`}
                      style={{ animationDelay: `${i * 30}ms` }}
                    >
                      <td className={`${td} text-center text-gray-400 dark:text-[#9b8c86]`}>{i + 1}</td>
                      <td className={`${td} text-center`}>{fmtDate(t.trip_date)}</td>
                      <td className={`${td} text-center`}>
                        <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${kind.cls}`}>{kind.label}</span>
                      </td>
                      <td className="truncate !px-2 py-2.5 text-xs text-gray-700 dark:text-[#ded2cc]" title={t.work_description}>
                        {kind.label === 'Прочее' ? t.work_description : (t.work_description.includes(': ') ? t.work_description.split(': ').slice(1).join(': ') : '—')}
                      </td>
                      <td className={`${td} text-center font-semibold`}>{t.distance ? fmt(t.distance, 0) : '—'}</td>
                      <td className={`${td} hidden text-center xl:table-cell`}>{t.pump_min ? fmt(t.pump_min, 0) : '—'}</td>
                      <td className={`${td} hidden text-center xl:table-cell`}>{t.no_pump_min ? fmt(t.no_pump_min, 0) : '—'}</td>
                      <td className={`${td} hidden text-center xl:table-cell`}>{t.shift_duty_min ? fmt(t.shift_duty_min, 0) : '—'}</td>
                      <td className={`${td} text-center`}>{fmt(t.odometer, 0)}</td>
                      <td className={`${td} text-center font-semibold ${t.fuel_filled ? 'text-sky-700 dark:text-[#7dd3fc]' : 'text-gray-400'}`}>{t.fuel_filled ? fmt(t.fuel_filled) : '—'}</td>
                      <td className={`${td} text-center font-bold text-primary-700 dark:text-[#ffa294]`}>{fmt(t.fuel_used)}</td>
                      <td className={`${td} text-center font-bold ${leftNeg ? 'text-red-600 dark:text-[#fca5a5]' : 'text-emerald-700 dark:text-[#86efac]'}`}>{fmt(t.fuel_left)}</td>
                      <td className={`${td} text-center`}>
                        <div className="flex justify-center gap-1" onClick={(e) => e.stopPropagation()}>
                          {canEdit(t) && (
                            <button type="button" onClick={() => onEdit(t)} className="rounded-lg p-1.5 text-gray-600 hover:bg-gray-100 dark:text-[#ded2cc] dark:hover:bg-[#2b2521]">
                              <Pencil size={14} />
                            </button>
                          )}
                          {canDelete(t) && (
                            <button type="button" onClick={() => onDelete(t)} className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:text-[#ffa294] dark:hover:bg-[#3a1918]">
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* ИТОГИ */}
          <div className="trip-row-in md:sticky md:bottom-0 z-10 bg-gradient-to-t from-gray-100 to-gray-50 dark:from-[#1a1614] dark:to-[#241f1c] border-t-2 border-gray-400 dark:border-gray-500 md:shadow-[0_-4px_12px_rgba(0,0,0,0.1)]">
            <div className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-gray-900 dark:text-[#faf6f4]">
                    📊 ИТОГО: {trips.length} {trips.length === 1 ? 'выезд' : trips.length < 5 ? 'выезда' : 'выездов'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-sm tabular-nums">
                  <div className="text-center"><div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Пробег</div><div className="font-bold text-gray-900 dark:text-[#faf6f4]">{fmt(totals.km, 0)} км</div></div>
                  <div className="text-center"><div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Насос</div><div className="font-bold text-gray-900 dark:text-[#faf6f4]">{fmt(totals.pump, 0)} мин</div></div>
                  <div className="text-center"><div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Без нас.</div><div className="font-bold text-gray-900 dark:text-[#faf6f4]">{fmt(totals.noPump, 0)} мин</div></div>
                  <div className="text-center"><div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Смена</div><div className="font-bold text-gray-900 dark:text-[#faf6f4]">{fmt(totals.shift, 0)} мин</div></div>
                  <div className="text-center"><div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Заправлено</div><div className="font-bold text-sky-700 dark:text-[#7dd3fc]">{fmt(totals.filled)} л</div></div>
                  <div className="text-center"><div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Расход</div><div className="font-bold text-primary-700 dark:text-[#ffa294]">{fmt(totals.used)} л</div></div>
                  <div className="text-center px-3 py-1 rounded-lg bg-[#8a1c2b] text-white">
                    <div className="text-[10px] uppercase text-white/80">Остаток</div>
                    <div className="font-bold text-base">{fmt(last?.fuel_left ?? 0)} л</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
