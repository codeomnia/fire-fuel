import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, CheckCircle2, RefreshCw, X, Zap } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { fmtNum } from '@/lib/vehicleCard'
import type { Vehicle } from '@/types/database'

/** Ответ RPC bulk_shift_preview по одной машине. */
type ShiftPreviewRow = {
  vehicle_id: string
  shift_minutes: number | null
  no_norm: boolean
  month_closed: boolean
  has_shift: boolean
  fuel_left: number
  fuel_need: number
  fuel_short: boolean
  can_create: boolean
}

type Row = ShiftPreviewRow & { vehicle: Vehicle }

type Props = {
  vehicles: Vehicle[]
  todayIso: string
  todayLabel: string
  onClose: () => void
  /** Вызывается после создания записей, чтобы страница перечитала карточки. */
  onFinished: () => void | Promise<void>
  /** Показывает/скрывает состояние «Создаём…» на кнопке в форме. */
  onBusyChange?: (busy: boolean) => void
}

/** Короткая причина, по которой машину нельзя выбрать. */
function blockReason(r: Row): string | null {
  if (r.no_norm) return 'нет нормы смены'
  if (r.month_closed) return 'месяц закрыт'
  if (r.has_shift) return 'смена уже проставлена'
  if (r.fuel_short)
    return `недостаточно топлива: остаток ${fmtNum(r.fuel_left)} л < нормы ${fmtNum(r.fuel_need)} л`
  if (!r.can_create) return 'машина недоступна'
  return null
}

/** Группировка причин пропуска для итоговой сводки. */
function summarize(rows: Row[], selected: Set<string>): { text: string; count: number }[] {
  const map = new Map<string, number>()
  const add = (key: string) => map.set(key, (map.get(key) ?? 0) + 1)
  for (const r of rows) {
    const reason = blockReason(r)
    if (reason) {
      add(reason.split(':')[0])
      continue
    }
    if (!selected.has(r.vehicle_id)) add('снято вручную')
  }
  return [...map.entries()].map(([text, count]) => ({ text, count }))
}

export default function TodayShiftModal({ vehicles, todayIso, todayLabel, onClose, onFinished, onBusyChange }: Props) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [creating, setCreating] = useState(false)
  const [createdCount, setCreatedCount] = useState<number | null>(null)
  const [failedCount, setFailedCount] = useState(0)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    setCreatedCount(null)
    setFailedCount(0)
    const ids = vehicles.map((v) => v.id)
    if (ids.length === 0) {
      setRows([])
      setSelected(new Set())
      setLoading(false)
      return
    }
    const { data, error: rpcError } = await supabase.rpc('bulk_shift_preview', {
      p_vehicle_ids: ids,
      p_trip_date: todayIso,
    })
    if (rpcError) {
      setError(rpcError.message)
      setLoading(false)
      return
    }
    const byId = new Map<string, ShiftPreviewRow>()
    for (const item of (data ?? []) as ShiftPreviewRow[]) byId.set(item.vehicle_id, item)
    const merged: Row[] = vehicles.map((v) => {
      const p = byId.get(v.id)
      if (!p) {
        return {
          vehicle: v,
          vehicle_id: v.id,
          shift_minutes: v.shift_minutes,
          no_norm: (v.shift_minutes ?? 0) <= 0,
          month_closed: false,
          has_shift: false,
          fuel_left: 0,
          fuel_need: 0,
          fuel_short: false,
          can_create: false,
        }
      }
      return { ...p, vehicle: v }
    })
    setRows(merged)
    setSelected(new Set(merged.filter((r) => r.can_create).map((r) => r.vehicle_id)))
    setLoading(false)
  }, [vehicles, todayIso])

  useEffect(() => {
    load()
  }, [load])

  // Блокируем прокрутку страницы под окном
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  // Esc закрывает окно (кроме момента создания)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !creating) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [creating, onClose])

  const available = useMemo(() => rows.filter((r) => r.can_create), [rows])
  const selectedIds = useMemo(
    () => rows.filter((r) => r.can_create && selected.has(r.vehicle_id)).map((r) => r.vehicle_id),
    [rows, selected],
  )
  const allSelected = available.length > 0 && selectedIds.length === available.length
  const done = createdCount !== null

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(available.map((r) => r.vehicle_id)))
  }

  const create = async () => {
    if (selectedIds.length === 0 || creating) return
    setCreating(true)
    onBusyChange?.(true)
    let created = 0
    let failed = 0
    const { data, error: batchError } = await supabase.rpc('bulk_shift_duty', {
      p_vehicle_ids: selectedIds,
      p_trip_date: todayIso,
    })
    if (!batchError) {
      created += Number((data as { created?: number } | null)?.created ?? 0)
    } else {
      // Пакетный вызов мог упасть целиком из-за одной машины —
      // повторяем по одной, чтобы остальным смены всё же создались.
      console.warn('bulk_shift_duty:', batchError.message)
      for (const id of selectedIds) {
        const one = await supabase.rpc('bulk_shift_duty', {
          p_vehicle_ids: [id],
          p_trip_date: todayIso,
        })
        if (!one.error) created += Number((one.data as { created?: number } | null)?.created ?? 0)
        else failed += 1
      }
    }
    setCreating(false)
    onBusyChange?.(false)
    setCreatedCount(created)
    setFailedCount(failed)
    await onFinished()
  }

  const skippedTotal = done ? Math.max(0, rows.length - (createdCount ?? 0)) : 0
  const reasons = useMemo(() => summarize(rows, selected), [rows, selected])

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !creating) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="today-shift-title"
        className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl dark:bg-[#1e1a18] sm:max-h-[85vh] sm:max-w-2xl sm:rounded-2xl"
      >
        {/* Шапка */}
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-4 py-3.5 dark:border-[#332c29] sm:px-5">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-100 dark:bg-amber-900/30">
              <Zap size={19} className="text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <h3 id="today-shift-title" className="text-base font-bold text-gray-900 dark:text-[#faf6f4]">
                Смена на сегодня
              </h3>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-[#b3a49e]">
                {todayLabel} · выберите пожарные машины, которым создать «Смену караула»
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={load}
              disabled={loading || creating}
              className="grid h-9 w-9 place-items-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50 dark:text-[#b3a49e] dark:hover:bg-[#2b2521] dark:hover:text-[#f1e9e5]"
              title="Обновить список"
              aria-label="Обновить список"
            >
              <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={creating}
              className="grid h-9 w-9 place-items-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50 dark:text-[#b3a49e] dark:hover:bg-[#2b2521] dark:hover:text-[#f1e9e5]"
              aria-label="Закрыть"
            >
              <X size={19} />
            </button>
          </div>
        </div>

        {/* Содержимое */}
        <div className="flex-1 overflow-y-auto overscroll-contain">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 px-4 py-14">
              <span className="h-8 w-8 animate-spin rounded-full border-4 border-primary-200 border-t-primary-700 dark:border-[#3a322e] dark:border-t-[#ff8a7a]" />
              <p className="text-sm text-gray-500 dark:text-[#b3a49e]">Проверяем машины…</p>
            </div>
          ) : error ? (
            <div className="px-4 py-10 text-center sm:px-6">
              <AlertCircle className="mx-auto mb-3 h-10 w-10 text-red-500" />
              <p className="text-sm font-semibold text-gray-900 dark:text-[#faf6f4]">
                Не удалось получить список машин
              </p>
              <p className="mx-auto mt-1 max-w-md break-words text-xs text-gray-500 dark:text-[#b3a49e]">
                {error}
              </p>
              <button type="button" onClick={load} className="btn-secondary mt-4">
                <RefreshCw size={15} className="mr-1.5" /> Повторить
              </button>
            </div>
          ) : done ? (
            /* Итоговая сводка после создания */
            <div className="px-4 py-8 sm:px-6">
              <div className="text-center">
                <div
                  className={`mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full ${
                    (createdCount ?? 0) > 0
                      ? 'bg-emerald-100 dark:bg-emerald-900/30'
                      : 'bg-amber-100 dark:bg-amber-900/30'
                  }`}
                >
                  {(createdCount ?? 0) > 0 ? (
                    <CheckCircle2 size={30} className="text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AlertCircle size={30} className="text-amber-600 dark:text-amber-400" />
                  )}
                </div>
                <p className="text-lg font-bold text-gray-900 dark:text-[#faf6f4]">
                  Создано: {createdCount} · пропущено: {skippedTotal}
                </p>
                <p className="mt-1 text-sm text-gray-500 dark:text-[#b3a49e]">
                  {(createdCount ?? 0) > 0
                    ? `Записи «Смена караула» на ${todayLabel} добавлены в карточки.`
                    : 'Новые записи не появились.'}
                </p>
              </div>

              {(reasons.length > 0 || failedCount > 0) && (
                <div className="mx-auto mt-5 max-w-md rounded-xl border border-gray-200 bg-gray-50 p-3.5 text-left dark:border-[#332c29] dark:bg-[#241f1c]">
                  <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-[#b3a49e]">
                    Причины пропуска
                  </div>
                  <ul className="space-y-1 text-sm text-gray-700 dark:text-[#ded2cc]">
                    {reasons.map((r) => (
                      <li key={r.text} className="flex items-baseline justify-between gap-3">
                        <span>{r.text}</span>
                        <span className="font-semibold tabular-nums">{r.count}</span>
                      </li>
                    ))}
                    {failedCount > 0 && (
                      <li className="flex items-baseline justify-between gap-3 text-red-600 dark:text-[#ff9b8f]">
                        <span>ошибка при создании</span>
                        <span className="font-semibold tabular-nums">{failedCount}</span>
                      </li>
                    )}
                  </ul>
                </div>
              )}
            </div>
          ) : rows.length === 0 ? (
            <div className="px-4 py-12 text-center sm:px-6">
              <AlertCircle className="mx-auto mb-3 h-10 w-10 text-gray-400" />
              <p className="text-sm font-semibold text-gray-900 dark:text-[#faf6f4]">Нет доступной пожарной техники</p>
              <p className="mt-1 text-xs text-gray-500 dark:text-[#b3a49e]">Обратитесь к администратору.</p>
            </div>
          ) : available.length === 0 ? (
            /* Ни одна машина не доступна — без списка */
            <div className="px-4 py-10 text-center sm:px-6">
              <AlertCircle className="mx-auto mb-3 h-10 w-10 text-amber-500" />
              <p className="text-base font-semibold text-gray-900 dark:text-[#faf6f4]">
                Нет машин, доступных для создания смены
              </p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-gray-500 dark:text-[#b3a49e]">
                На {todayLabel} всем пожарным машинам смена уже проставлена, месяц закрыт, нет нормы смены или не
                хватает топлива.
              </p>
              <ul className="mx-auto mt-4 max-w-sm space-y-1 rounded-xl border border-gray-200 bg-gray-50 p-3 text-left text-sm text-gray-700 dark:border-[#332c29] dark:bg-[#241f1c] dark:text-[#ded2cc]">
                {reasons.map((r) => (
                  <li key={r.text} className="flex items-baseline justify-between gap-3">
                    <span>{r.text}</span>
                    <span className="font-semibold tabular-nums">{r.count}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-2 dark:border-[#2b2521] sm:px-5">
                <span className="text-xs text-gray-500 dark:text-[#b3a49e]">
                  Доступно {available.length} из {rows.length}
                </span>
                <button
                  type="button"
                  onClick={toggleAll}
                  className="rounded-md px-2 py-1 text-xs font-semibold text-primary-700 transition hover:bg-primary-50 dark:text-[#ffa294] dark:hover:bg-[#351615]"
                >
                  {allSelected ? 'Снять все' : 'Выбрать все'}
                </button>
              </div>
              <ul className="divide-y divide-gray-100 dark:divide-[#2b2521]">
                {rows.map((r) => {
                  const reason = blockReason(r)
                  const blocked = !!reason
                  const checked = !blocked && selected.has(r.vehicle_id)
                  return (
                    <li key={r.vehicle_id}>
                      <label
                        className={`flex cursor-pointer items-start gap-3 px-4 py-3 transition sm:px-5 ${
                          blocked
                            ? 'cursor-not-allowed opacity-80'
                            : 'hover:bg-gray-50 dark:hover:bg-[#26211e]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 shrink-0 accent-primary-600 disabled:cursor-not-allowed"
                          checked={checked}
                          disabled={blocked || creating}
                          onChange={() => toggle(r.vehicle_id)}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="text-sm font-bold text-gray-900 dark:text-[#faf6f4]">
                              {r.vehicle.plate}
                            </span>
                            <span className="truncate text-xs text-gray-500 dark:text-[#b3a49e]">
                              {[r.vehicle.brand, r.vehicle.unit?.name].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                          <span className="mt-0.5 block text-xs text-gray-500 dark:text-[#b3a49e]">
                            {r.shift_minutes != null && r.shift_minutes > 0
                              ? `Норма смены: ${fmtNum(r.shift_minutes, 0)} мин · расход ${fmtNum(r.fuel_need)} л`
                              : 'Норма смены не задана'}
                          </span>
                          {reason && (
                            <span className="mt-1 block text-xs font-medium text-amber-700 dark:text-[#ffcf8b]">
                              {reason}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </div>

        {/* Подвал */}
        <div className="border-t border-gray-200 bg-gray-50 px-4 py-3 dark:border-[#332c29] dark:bg-[#241f1c] sm:px-5">
          {done ? (
            <button type="button" className="btn-primary w-full" onClick={onClose}>
              Готово
            </button>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-gray-700 dark:text-[#ded2cc]">
                Будет создано записей:{' '}
                <span className="font-bold tabular-nums text-gray-900 dark:text-[#faf6f4]">
                  {selectedIds.length}
                </span>
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary flex-1 sm:flex-none" onClick={onClose} disabled={creating}>
                  Отмена
                </button>
                <button
                  type="button"
                  className="btn-primary flex-1 sm:flex-none"
                  onClick={create}
                  disabled={creating || loading || !!error || selectedIds.length === 0}
                >
                  {creating ? (
                    <>
                      <span className="mr-1.5 h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                      Создаём…
                    </>
                  ) : (
                    <>
                      <Zap size={16} className="mr-1.5" />
                      Создать
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
