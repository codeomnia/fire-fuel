import { Pencil, Trash2, Edit3 } from 'lucide-react'
import type { VehicleCardTrip } from '@/types/database'
import { fmtDate } from '@/lib/vehicleCard'
import { usePrecision } from '@/hooks/usePrecision'

type Props = {
  trips: VehicleCardTrip[]
  canEdit: (trip: VehicleCardTrip) => boolean
  canDelete: (trip: VehicleCardTrip) => boolean
  editingId: string | null
  onEdit: (trip: VehicleCardTrip) => void
  onDelete: (trip: VehicleCardTrip) => void
}

// ВАЖНО: без sticky/z-10 — иначе заголовок таблицы накладывается на sticky-форму сверху
const th = 'px-2 py-2 text-left text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-[#b3a49e]'
const td = 'px-2 py-2 text-xs whitespace-nowrap'

export default function VehicleTripsTable({ trips, canEdit, canDelete, editingId, onEdit, onDelete }: Props) {
  const { decimals } = usePrecision()
  const fmt = (v: number | null | undefined, d?: number) => {
    const n = Number(v ?? 0)
    return n.toLocaleString('ru-RU', { minimumFractionDigits: d ?? decimals, maximumFractionDigits: d ?? decimals })
  }

  const totals = trips.reduce(
    (acc, t) => {
      acc.km += Number(t.distance ?? 0)
      acc.pump += Number(t.pump_min ?? 0)
      acc.noPump += Number(t.no_pump_min ?? 0)
      acc.shift += Number(t.shift_duty_min ?? 0)
      acc.filled += Number(t.fuel_filled ?? 0)
      acc.used += Number(t.fuel_used ?? 0)
      return acc
    },
    { km: 0, pump: 0, noPump: 0, shift: 0, filled: 0, used: 0 }
  )
  const last = trips.length > 0 ? trips[trips.length - 1] : null

  return (
    <div className="card p-0 overflow-hidden">
      <div className="border-b border-gray-100 px-4 py-3 dark:border-[#332c29]">
        <h3 className="font-semibold text-gray-800 dark:text-[#f1e9e5]">
          Выезды за месяц ({trips.length})
        </h3>
        <p className="text-xs text-gray-500 dark:text-[#b3a49e]">
          Кликните по строке для редактирования. Итоги закреплены внизу экрана.
        </p>
      </div>

      {trips.length === 0 ? (
        <div className="py-12 text-center text-gray-500 dark:text-[#9b8c86]">
          За выбранный месяц выездов пока нет. Используйте форму выше для добавления первого выезда.
        </div>
      ) : (
        <>
          {/* Мобильная версия: карточки */}
          <div className="divide-y divide-gray-100 md:hidden dark:divide-[#332c29]">
            {trips.map((t, i) => (
              <div
                key={t.id}
                className={`space-y-2 p-4 cursor-pointer transition ${
                  editingId === t.id ? 'bg-primary-50 dark:bg-[#351615]' : 'hover:bg-gray-50 dark:hover:bg-[#26211e]'
                }`}
                onClick={() => canEdit(t) && onEdit(t)}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-gray-400 dark:text-[#9b8c86]">№ {i + 1}</span>
                  <span className="text-sm font-semibold text-gray-600 dark:text-[#c9bbb5]">
                    {fmtDate(t.trip_date)}
                  </span>
                  <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                    {canEdit(t) && (
                      <button
                        type="button"
                        onClick={() => onEdit(t)}
                        aria-label="Исправить выезд"
                        className="grid h-9 w-9 place-items-center rounded-lg bg-gray-100 text-gray-700 dark:bg-[#2b2521] dark:text-[#ded2cc]"
                      >
                        <Pencil size={14} />
                      </button>
                    )}
                    {canDelete(t) && (
                      <button
                        type="button"
                        onClick={() => onDelete(t)}
                        aria-label="Удалить выезд"
                        className="grid h-9 w-9 place-items-center rounded-lg bg-red-50 text-red-600 dark:bg-[#3a1918] dark:text-[#ffa294]"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-sm leading-snug text-gray-700 dark:text-[#ded2cc]">
                  {t.work_description}
                </p>
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="rounded-lg bg-gray-100 px-2 py-1.5 dark:bg-[#2b2521]">
                    <div className="text-xs font-bold text-gray-800 dark:text-[#f1e9e5]">
                      {fmt(t.distance, 0)}
                    </div>
                    <div className="text-[9px] font-semibold uppercase text-gray-500 dark:text-[#9b8c86]">км</div>
                  </div>
                  <div className="rounded-lg bg-primary-50 px-2 py-1.5 dark:bg-[#3a1918]">
                    <div className="text-xs font-bold text-primary-700 dark:text-[#ffa294]">
                      {fmt(t.fuel_used)}
                    </div>
                    <div className="text-[9px] font-semibold uppercase text-gray-500 dark:text-[#9b8c86]">расход</div>
                  </div>
                  <div className="rounded-lg bg-[#8a1c2b] px-2 py-1.5">
                    <div className="text-xs font-bold text-white">{fmt(t.fuel_left)}</div>
                    <div className="text-[9px] font-semibold uppercase text-white/80">остаток</div>
                  </div>
                  <div className="rounded-lg bg-gray-100 px-2 py-1.5 dark:bg-[#2b2521]">
                    <div className="text-xs font-bold text-gray-800 dark:text-[#f1e9e5]">
                      {fmt(t.odometer, 0)}
                    </div>
                    <div className="text-[9px] font-semibold uppercase text-gray-500 dark:text-[#9b8c86]">спид.</div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Десктопная версия: таблица */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full table-fixed text-sm">
              <thead className="bg-gray-50 dark:bg-[#241f1c]">
                <tr className="border-b border-gray-200 dark:border-[#332c29]">
                  <th className={`${th} w-[44px]`} title="№ п/п">№</th>
                  <th className={`${th} w-[92px]`}>Дата</th>
                  <th className={th}>Характер выезда и место работы</th>
                  <th className={`${th} w-[70px] text-right`} title="Пройдено км.">Км</th>
                  <th className={`${th} w-[60px] text-center border-l border-gray-200 dark:border-[#332c29]`} title="с насосом (в мин.)">Насос</th>
                  <th className={`${th} w-[60px] text-center`} title="без насоса (в мин.)">Без нас.</th>
                  <th className={`${th} w-[60px] text-center`} title="при смене караула (в мин.)">Смена</th>
                  <th className={`${th} w-[92px] text-right`} title="показания спидометра">Спидометр</th>
                  <th className={`${th} w-[80px] text-right`} title="Заправлено топлива">Заправл.</th>
                  <th className={`${th} w-[80px] text-right`} title="Фактически израсходовано">Расход</th>
                  <th className={`${th} w-[92px] text-right`} title="Остаток в баке автомобиля">Остаток</th>
                  <th className={`${th} w-[72px]`}>Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-[#332c29]">
                {trips.map((t, i) => {
                  const isEditing = editingId === t.id
                  return (
                    <tr
                      key={t.id}
                      className={`cursor-pointer transition ${
                        isEditing
                          ? 'bg-primary-100 dark:bg-[#431b19]'
                          : 'hover:bg-gray-50 dark:hover:bg-[#241f1c]'
                      }`}
                      onClick={() => canEdit(t) && onEdit(t)}
                      title="Кликните для редактирования"
                    >
                      <td className={`${td} text-gray-400 dark:text-[#9b8c86]`}>{i + 1}</td>
                      <td className={td}>{fmtDate(t.trip_date)}</td>
                      <td className="truncate px-2 py-2 text-xs" title={t.work_description}>
                        {isEditing && <Edit3 size={12} className="inline mr-1 text-primary-600" />}
                        {t.work_description}
                      </td>
                      <td className={`${td} text-right`}>{t.distance ? fmt(t.distance, 0) : '—'}</td>
                      <td className={`${td} text-center`}>{t.pump_min ? fmt(t.pump_min, 0) : '—'}</td>
                      <td className={`${td} text-center`}>{t.no_pump_min ? fmt(t.no_pump_min, 0) : '—'}</td>
                      <td className={`${td} text-center`}>{t.shift_duty_min ? fmt(t.shift_duty_min, 0) : '—'}</td>
                      <td className={`${td} text-right`}>{fmt(t.odometer, 0)}</td>
                      <td className={`${td} text-right`}>{t.fuel_filled ? fmt(t.fuel_filled) : '—'}</td>
                      <td className={`${td} text-right font-semibold text-primary-700 dark:text-[#ffa294]`}>
                        {fmt(t.fuel_used)}
                      </td>
                      <td className={`${td} text-right font-semibold`}>{fmt(t.fuel_left)}</td>
                      <td className={`${td} text-right`} onClick={(e) => e.stopPropagation()}>
                        {canEdit(t) && (
                          <button
                            type="button"
                            onClick={() => onEdit(t)}
                            title="Исправить выезд"
                            className="rounded-lg p-1.5 text-gray-600 hover:bg-gray-100 dark:text-[#ded2cc] dark:hover:bg-[#2b2521]"
                          >
                            <Pencil size={14} />
                          </button>
                        )}
                        {canDelete(t) && (
                          <button
                            type="button"
                            onClick={() => onDelete(t)}
                            title="Удалить выезд"
                            className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:text-[#ffa294] dark:hover:bg-[#3a1918]"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Sticky footer с итогами — прилипает к НИЗУ экрана, не конфликтует с формой сверху */}
          <div className="sticky bottom-0 z-10 bg-gradient-to-t from-gray-100 to-gray-50 dark:from-[#1a1614] dark:to-[#241f1c] border-t-2 border-primary-300 dark:border-primary-700 shadow-[0_-4px_12px_rgba(0,0,0,0.1)]">
            <div className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-gray-900 dark:text-[#faf6f4]">
                    📊 ИТОГО: {trips.length} {trips.length === 1 ? 'выезд' : trips.length < 5 ? 'выезда' : 'выездов'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <div className="text-center">
                    <div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Пробег</div>
                    <div className="font-bold text-gray-900 dark:text-[#faf6f4]">{fmt(totals.km, 0)} км</div>
                  </div>
                  <div className="text-center">
                    <div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Насос</div>
                    <div className="font-bold text-gray-900 dark:text-[#faf6f4]">{fmt(totals.pump, 0)} мин</div>
                  </div>
                  <div className="text-center">
                    <div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Без нас.</div>
                    <div className="font-bold text-gray-900 dark:text-[#faf6f4]">{fmt(totals.noPump, 0)} мин</div>
                  </div>
                  <div className="text-center">
                    <div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Смена</div>
                    <div className="font-bold text-gray-900 dark:text-[#faf6f4]">{fmt(totals.shift, 0)} мин</div>
                  </div>
                  <div className="text-center">
                    <div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Заправлено</div>
                    <div className="font-bold text-gray-900 dark:text-[#faf6f4]">{fmt(totals.filled)} л</div>
                  </div>
                  <div className="text-center">
                    <div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Расход</div>
                    <div className="font-bold text-primary-700 dark:text-[#ffa294]">{fmt(totals.used)} л</div>
                  </div>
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
