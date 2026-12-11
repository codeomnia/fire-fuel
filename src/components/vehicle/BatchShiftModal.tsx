import { useState } from 'react'
import { X, Zap, Calendar } from 'lucide-react'
import type { Vehicle } from '@/types/database'

type Props = {
  vehicle: Vehicle
  month: string
  existingShiftDates: string[]
  onClose: () => void
  onConfirm: (dates: string[], shiftMinutes: number) => Promise<void>
  busy?: boolean
}

function getDaysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

function fmtDate(iso: string): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
}

export default function BatchShiftModal({ vehicle, month, existingShiftDates, onClose, onConfirm, busy }: Props) {
  const daysInMonth = getDaysInMonth(month)
  const shiftMinutes = vehicle.shift_minutes ?? 5

  const [fromDay, setFromDay] = useState(1)
  const [toDay, setToDay] = useState(daysInMonth)
  const [skipWeekends, setSkipWeekends] = useState(false)
  const [skipExisting, setSkipExisting] = useState(true)
  const [minutes, setMinutes] = useState(String(shiftMinutes))

  const generated: string[] = []
  for (let d = fromDay; d <= toDay; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`
    const dayOfWeek = new Date(date).getDay() // 0=вс, 6=сб
    if (skipWeekends && (dayOfWeek === 0 || dayOfWeek === 6)) continue
    if (skipExisting && existingShiftDates.includes(date)) continue
    generated.push(date)
  }

  const handleConfirm = async () => {
    if (generated.length === 0) return
    const mins = parseInt(minutes, 10)
    if (!Number.isFinite(mins) || mins <= 0) return
    await onConfirm(generated, mins)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white dark:bg-[#1e1a18] rounded-2xl shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in duration-200">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-[#332c29]">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-900/30 grid place-items-center">
              <Zap size={18} className="text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <h3 className="font-bold text-gray-900 dark:text-[#faf6f4]">Смены караула на месяц</h3>
              <p className="text-xs text-gray-500 dark:text-[#b3a49e]">{vehicle.plate} · {month}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-[#2b2521]" aria-label="Закрыть">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label text-xs">С даты</label>
              <div className="relative">
                <Calendar size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="number"
                  min={1}
                  max={daysInMonth}
                  className="input pl-9"
                  value={fromDay}
                  onChange={(e) => setFromDay(Math.max(1, Math.min(daysInMonth, parseInt(e.target.value) || 1)))}
                />
              </div>
            </div>
            <div>
              <label className="label text-xs">По дату</label>
              <div className="relative">
                <Calendar size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="number"
                  min={1}
                  max={daysInMonth}
                  className="input pl-9"
                  value={toDay}
                  onChange={(e) => setToDay(Math.max(fromDay, Math.min(daysInMonth, parseInt(e.target.value) || daysInMonth)))}
                />
              </div>
            </div>
          </div>

          <div>
            <label className="label text-xs">Минут на смену</label>
            <input
              type="number"
              min={1}
              className="input"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
            <p className="text-[11px] text-gray-500 dark:text-[#b3a49e] mt-1">
              По карточке: {shiftMinutes} мин · Расход за смену: {(shiftMinutes * 0.11).toFixed(2)} л
            </p>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 accent-primary-600"
                checked={skipWeekends}
                onChange={(e) => setSkipWeekends(e.target.checked)}
              />
              <span className="text-sm text-gray-700 dark:text-[#ded2cc]">Пропускать выходные (сб, вс)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 accent-primary-600"
                checked={skipExisting}
                onChange={(e) => setSkipExisting(e.target.checked)}
              />
              <span className="text-sm text-gray-700 dark:text-[#ded2cc]">
                Пропускать дни, где смена уже есть ({existingShiftDates.length})
              </span>
            </label>
          </div>

          <div className="rounded-lg bg-primary-50 dark:bg-[#351615] border border-primary-200 dark:border-primary-800 p-3">
            <div className="text-xs text-gray-600 dark:text-[#c9bbb5]">Будет создано выездов:</div>
            <div className="text-2xl font-extrabold text-primary-700 dark:text-[#ffa294]">
              {generated.length}
            </div>
            <div className="text-[11px] text-gray-500 dark:text-[#9b8c86] mt-1">
              {generated.length > 0 && (
                <>
                  с {fmtDate(generated[0])} по {fmtDate(generated[generated.length - 1])}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex gap-2 px-5 py-4 border-t border-gray-200 dark:border-[#332c29] bg-gray-50 dark:bg-[#241f1c]">
          <button
            type="button"
            className="btn-secondary flex-1"
            onClick={onClose}
            disabled={busy}
          >
            Отмена
          </button>
          <button
            type="button"
            className="btn-primary flex-1"
            onClick={handleConfirm}
            disabled={busy || generated.length === 0}
          >
            <Zap size={16} className="mr-1.5" />
            {busy ? 'Создание...' : `Создать ${generated.length} вые${generated.length === 1 ? 'зд' : generated.length < 5 ? 'зда' : 'здов'}`}
          </button>
        </div>
      </div>
    </div>
  )
}
