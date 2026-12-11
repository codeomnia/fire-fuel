import { Pencil, Trash2 } from 'lucide-react'
import type { VehicleCardTrip } from '@/types/database'
import { fmtDate } from '@/lib/vehicleCard'
import { usePrecision } from '@/hooks/usePrecision'

type Props = {
  trips: VehicleCardTrip[]
  canEdit: (trip: VehicleCardTrip) => boolean
  canDelete: (trip: VehicleCardTrip) => boolean
  onEdit: (trip: VehicleCardTrip) => void
  onDelete: (trip: VehicleCardTrip) => void
}

const th = 'px-2 py-2 text-left text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-[#b3a49e]'
const td = 'px-2 py-2.5 text-xs whitespace-nowrap'

export default function VehicleTripsTable({ trips, canEdit, canDelete, onEdit, onDelete }: Props) {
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
          Формат эксплуатационной карточки: нажмите на строку, чтобы исправить выезд.
        </p>
      </div>

      {trips.length === 0 ? (
        <div className="py-12 text-center text-gray-500 dark:text-[#9b8c86]">
          За выбранный месяц выездов пока нет
        </div>
      ) : (
        <>
          <div className="divide-y divide-gray-100 md:hidden dark:divide-[#332c29]">
            {trips.map((t, i) => (
              <div key={t.id} className="space-y-2 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-gray-400 dark:text-[#9b8c86]">№ {i + 1}</span>
                  <span className="text-sm font-semibold text-gray-600 dark:text-[#c9bbb5]">
                    {fmtDate(t.trip_date)}
                  </span>
                  <div className="flex gap-1">
                    {canEdit(t) && (
                      <button
                        type="button"
                        onClick={() => onEdit(t)}
                        aria-label="Исправить выезд"
                        className="grid h-10 w-10 place-items-center rounded-xl bg-gray-100 text-gray-700 dark:bg-[#2b2521] dark:text-[#ded2cc]"
                      >
                        <Pencil size={16} />
                      </button>
                    )}
                    {canDelete(t) && (
                      <button
                        type="button"
                        onClick={() => onDelete(t)}
                        aria-label="Удалить выезд"
                        className="grid h-10 w-10 place-items-center rounded-xl bg-primary-50 text-primary-600 dark:bg-[#3a1918] dark:text-[#ffa294]"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[15px] leading-snug text-gray-700 dark:text-[#ded2cc]">
                  {t.work_description}
                </p>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-gray-100 px-2 py-2 dark:bg-[#2b2521]">
                    <div className="text-sm font-extrabold text-gray-800 dark:text-[#f1e9e5]">
                      {fmt(t.distance, 0)}
                    </div>
                    <div className="text-[10px] font-semibold uppercase text-gray-500 dark:text-[#9b8c86]">км</div>
                  </div>
                  <div className="rounded-xl bg-primary-50 px-2 py-2 dark:bg-[#3a1918]">
                    <div className="text-sm font-extrabold text-primary-700 dark:text-[#ffa294]">
                      {fmt(t.fuel_used)}
                    </div>
                    <div className="text-[10px] font-semibold uppercase text-gray-500 dark:text-[#9b8c86]">расход</div>
                  </div>
                  <div className="rounded-xl bg-[#8a1c2b] px-2 py-2">
                    <div className="text-sm font-extrabold text-white">{fmt(t.fuel_left)}</div>
                    <div className="text-[10px] font-semibold uppercase text-white/80">остаток</div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full table-fixed text-sm">
              <thead className="bg-gray-50 dark:bg-[#241f1c]">
                <tr className="border-b border-gray-200 dark:border-[#332c29]">
                  <th className={`${th} w-[44px]`} title="№ п/п">
                    №
                  </th>
                  <th className={`${th} w-[92px]`}>Дата</th>
                  <th className={th}>Характер выезда и место работы</th>
                  <th className={`${th} w-[80px] text-right`} title="Пройдено км.">
                    Км
                  </th>
                  <th
                    className={`${th} w-[168px] text-center border-l border-gray-200 dark:border-[#332c29]`}
                    colSpan={3}
                  >
                    Работа пожарного автомобиля
                  </th>
                  <th className={`${th} w-[92px] text-right`} title="показания спидометра">
                    Спидометр
                  </th>
                  <th className={`${th} w-[86px] text-right`} title="Заправлено топлива">
                    Заправлено
                  </th>
                  <th className={`${th} w-[86px] text-right`} title="Фактически израсходовано">
                    Расход
                  </th>
                  <th
                    className={`${th} w-[92px] text-right`}
                    title="Остаток в баке автомобиля"
                  >
                    Остаток
                  </th>
                  <th className={`${th} w-[72px]`} />
                </tr>
                <tr className="border-b border-gray-200 text-[10px] dark:border-[#332c29]">
                  <th className={th} />
                  <th className={th} />
                  <th className={th} />
                  <th className={th} />
                  <th className={`${th} text-center`} title="с насосом (в мин.)">
                    с насосом
                  </th>
                  <th className={`${th} text-center`} title="без насоса (в мин.)">
                    без насоса
                  </th>
                  <th className={`${th} text-center`} title="при смене караула (в мин.)">
                    смена
                  </th>
                  <th className={th} />
                  <th className={th} />
                  <th className={th} />
                  <th className={th} />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-[#332c29]">
                {trips.map((t, i) => (
                  <tr key={t.id} className="hover:bg-gray-50 dark:hover:bg-[#241f1c]">
                    <td className={`${td} text-gray-400 dark:text-[#9b8c86]`}>{i + 1}</td>
                    <td className={td}>{fmtDate(t.trip_date)}</td>
                    <td className="truncate px-2 py-2.5 text-xs" title={t.work_description}>
                      {t.work_description}
                    </td>
                    <td className={`${td} text-right`}>{fmt(t.distance, 0)}</td>
                    <td className={`${td} text-center`}>{t.pump_min ? fmt(t.pump_min, 0) : '—'}</td>
                    <td className={`${td} text-center`}>{t.no_pump_min ? fmt(t.no_pump_min, 0) : '—'}</td>
                    <td className={`${td} text-center`}>{t.shift_duty_min ? fmt(t.shift_duty_min, 0) : '—'}</td>
                    <td className={`${td} text-right`}>{fmt(t.odometer, 0)}</td>
                    <td className={`${td} text-right`}>{t.fuel_filled ? fmt(t.fuel_filled) : '—'}</td>
                    <td
                      className={`${td} text-right font-semibold text-primary-700 dark:text-[#ffa294]`}
                    >
                      {fmt(t.fuel_used)}
                    </td>
                    <td className={`${td} text-right font-semibold`}>{fmt(t.fuel_left)}</td>
                    <td className={`${td} text-right`}>
                      {canEdit(t) && (
                        <button
                          type="button"
                          onClick={() => onEdit(t)}
                          title="Исправить выезд"
                          className="rounded-lg p-1.5 text-gray-600 hover:bg-gray-100 dark:text-[#ded2cc] dark:hover:bg-[#2b2521]"
                        >
                          <Pencil size={15} />
                        </button>
                      )}
                      {canDelete(t) && (
                        <button
                          type="button"
                          onClick={() => onDelete(t)}
                          title="Удалить выезд"
                          className="rounded-lg p-1.5 text-primary-600 hover:bg-primary-50 dark:text-[#ffa294] dark:hover:bg-[#3a1918]"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-gray-50 font-bold text-gray-800 dark:bg-[#241f1c] dark:text-[#f1e9e5]">
                <tr>
                  <td className={td}>Итого</td>
                  <td className={td} />
                  <td className={`${td} text-xs`}>{trips.length} выездов</td>
                  <td className={`${td} text-right`}>{fmt(totals.km, 0)}</td>
                  <td className={`${td} text-center`}>{fmt(totals.pump, 0)}</td>
                  <td className={`${td} text-center`}>{fmt(totals.noPump, 0)}</td>
                  <td className={`${td} text-center`}>{fmt(totals.shift, 0)}</td>
                  <td className={`${td} text-right`}>{fmt(last?.odometer ?? 0, 0)}</td>
                  <td className={`${td} text-right`}>{fmt(totals.filled)}</td>
                  <td className={`${td} text-right`} title={`Точное значение: ${totals.used.toFixed(3)} л`}>
                    {fmt(totals.used)}
                  </td>
                  <td className={`${td} text-right`}>{fmt(last?.fuel_left ?? 0)}</td>
                  <td className={td} />
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
