import { useState } from 'react'
import { Check, Fuel, Pencil, X, ChevronDown, ChevronUp, Hash, Route } from 'lucide-react'
import type { MonthOpeningSave, Vehicle, VehicleCard } from '@/types/database'
import { monthLabel, normalizePlate, shiftMonth } from '@/lib/vehicleCard'
import { usePrecision } from '@/hooks/usePrecision'
import CountUp from './CountUp'

type Props = {
  vehicle: Vehicle
  card: VehicleCard | undefined
  month: string
  busy: boolean
  onSaveOpening: (payload: MonthOpeningSave) => Promise<void>
}

type EditKey = 'openingFuel' | 'filled' | 'openingOdometer' | null

function Badge({ children, tone = 'muted' }: { children: React.ReactNode; tone?: 'muted' | 'manual' }) {
  const cls = tone === 'manual'
    ? 'bg-amber-100 text-amber-800 dark:bg-[#4a3514] dark:text-[#ffdb92]'
    : 'bg-gray-100 text-gray-500 dark:bg-[#2b2521] dark:text-[#9b8c86]'
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${cls}`}>{children}</span>
}

export default function VehicleCardHeader({ vehicle, card, month, busy, onSaveOpening }: Props) {
  const { decimals, toggle } = usePrecision()
  const [expanded, setExpanded] = useState(false)
  const [edit, setEdit] = useState<EditKey>(null)
  const [draft, setDraft] = useState('')
  const [manualFilled, setManualFilled] = useState(false)

  const fmt = (v: number | null | undefined, d?: number) => {
    const n = Number(v ?? 0)
    return n.toLocaleString('ru-RU', { minimumFractionDigits: d ?? decimals, maximumFractionDigits: d ?? decimals })
  }

  const openingFuel = card?.opening_fuel ?? 0
  const openingOdometer = card?.opening_odometer ?? 0
  const filledTotal = card?.filled_total ?? 0
  const filledAuto = card?.filled_auto ?? 0
  const closingFuel = card?.closing_fuel ?? openingFuel
  const closingOdometer = card?.closing_odometer ?? openingOdometer

  // Километраж: из RPC km_total, иначе fallback — сумма distance по выездам (методика Excel)
  const kmFromTrips = (card?.trips ?? []).reduce((s, t) => s + Number(t.distance ?? 0), 0)
  const kmTotal = card?.km_total ?? kmFromTrips
  // Контроль: разница спидометра (если ведётся корректно — совпадает с kmTotal)
  const odoDiff = Number(closingOdometer) - Number(openingOdometer)

  const startEdit = (key: EditKey, value: number) => { setEdit(key); setDraft(String(value)); setManualFilled(false) }
  const cancel = () => { setEdit(null); setDraft('') }
  const save = async (payload: MonthOpeningSave) => { await onSaveOpening(payload); cancel() }

  const saveDraft = async () => {
    const value = parseFloat(draft)
    if (!Number.isFinite(value) || value < 0) return
    if (edit === 'openingFuel') await save({ scope: 'current', openingFuel: value })
    else if (edit === 'openingOdometer') await save({ scope: 'current', openingOdometer: value })
    else if (edit === 'filled') await save({ scope: 'current', monthFuelFilled: value, monthFuelFilledManual: manualFilled || Boolean(card?.filled_manual) })
  }

  const tileCls = 'rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-[#332c29] dark:bg-[#241f1c] transition-all duration-300 hover:shadow-md'
  const labelCls = 'text-xs leading-tight text-gray-500 dark:text-[#b3a49e]'
  const valueCls = 'text-xl font-extrabold leading-none text-gray-900 dark:text-[#faf6f4]'

  const editBox = () => (
    <div className="mt-2 flex items-center gap-2">
      <input type="number" inputMode="decimal" min="0" step="0.001" className="input !min-h-[44px] !py-2" value={draft} autoFocus onChange={(e) => setDraft(e.target.value)} />
      <button type="button" className="btn-primary !min-h-[44px] !px-3" onClick={saveDraft} disabled={busy}><Check size={18} /></button>
      <button type="button" className="btn-secondary !min-h-[44px] !px-3" onClick={cancel}><X size={18} /></button>
    </div>
  )

  const pencil = (key: EditKey, value: number, title: string) => (
    <button type="button" className="rounded-lg p-2 text-gray-500 hover:bg-white hover:text-primary-700 dark:text-[#9b8c86] dark:hover:bg-[#2b2521]" onClick={() => startEdit(key, value)} title={title}>
      <Pencil size={16} />
    </button>
  )

  return (
    <div className="card overflow-hidden">
      {/* STRIP — всегда виден */}
      <div
        className="cursor-pointer select-none bg-gradient-to-r from-gray-50 to-white dark:from-[#241f1c] dark:to-[#1e1a18] px-4 py-3 transition-colors hover:from-gray-100 hover:to-gray-50 dark:hover:from-[#2b2521] dark:hover:to-[#241f1c]"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2">
              {expanded ? <ChevronUp size={18} className="text-primary-600" /> : <ChevronDown size={18} className="text-gray-400" />}
              <div className="min-w-0">
                <div className="font-extrabold text-gray-900 dark:text-[#faf6f4] truncate">{normalizePlate(vehicle.plate)}</div>
                <div className="text-xs text-gray-500 dark:text-[#b3a49e] truncate">
                  {vehicle.brand}{vehicle.vehicle_type ? ` · ${vehicle.vehicle_type}` : ''}{vehicle.unit?.name ? ` · ${vehicle.unit.name}` : ''}
                </div>
              </div>
            </div>
            <div className="hidden sm:flex items-center gap-1.5">
              {vehicle.fuel_type && <Badge>{vehicle.fuel_type}</Badge>}
              <Badge>{monthLabel(month)}</Badge>
            </div>
          </div>

          {/* Производные показатели + ЯВНЫЙ ПРОБЕГ */}
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <div className="text-center">
              <div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Остаток 1-го</div>
              <div className="font-bold text-gray-900 dark:text-[#faf6f4]"><CountUp value={openingFuel} decimals={decimals} suffix=" л" /></div>
            </div>
            <div className="text-center">
              <div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Заправлено</div>
              <div className="font-bold text-gray-900 dark:text-[#faf6f4]"><CountUp value={filledTotal} decimals={decimals} suffix=" л" /></div>
            </div>
            {/* ПРОБЕГ ЗА МЕСЯЦ — крупно, с иконкой */}
            <div className="text-center px-3 py-1 rounded-lg bg-violet-50 dark:bg-[#2a2340] border border-violet-200 dark:border-violet-900">
              <div className="flex items-center justify-center gap-1 text-[10px] uppercase text-violet-600 dark:text-violet-300">
                <Route size={11} /> Пробег
              </div>
              <div className="font-extrabold text-violet-700 dark:text-[#c4b5fd]"><CountUp value={kmTotal} decimals={0} suffix=" км" /></div>
            </div>
            <div className="text-center">
              <div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Остаток след.</div>
              <div className="font-bold text-emerald-700 dark:text-[#86efac]"><CountUp value={closingFuel} decimals={decimals} suffix=" л" /></div>
            </div>
            <div className="text-center">
              <div className="text-[10px] uppercase text-gray-500 dark:text-[#9b8c86]">Спидометр</div>
              <div className="font-bold text-gray-900 dark:text-[#faf6f4]">{fmt(openingOdometer, 0)} → {fmt(closingOdometer, 0)}</div>
            </div>
            <div className="text-center px-3 py-1 rounded-lg bg-primary-50 dark:bg-[#351615]">
              <div className="text-[10px] uppercase text-primary-600 dark:text-primary-300">Расход</div>
              <div className="font-bold text-primary-700 dark:text-[#ffa294]"><CountUp value={card?.used_total ?? 0} decimals={decimals} suffix=" л" /></div>
            </div>
          </div>
        </div>
      </div>

      {/* РАСКРЫТАЯ ЧАСТЬ */}
      {expanded && (
        <div className="border-t border-gray-100 dark:border-[#332c29] p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold text-gray-700 dark:text-[#f1e9e5]">
              Границы месяца — редактирование якорей
            </div>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); toggle() }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 text-white px-3 py-1.5 text-xs font-bold hover:bg-blue-700 active:scale-95 transition shadow-sm"
              title="Переключить точность: сотые (0.00) или тысячные (0.000)"
            >
              <Hash size={14} />
              Точность: {decimals === 2 ? '0.00' : '0.000'} л
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className={tileCls}>
              <div className={labelCls}>Остаток топлива на 1-е число отчётного месяца</div>
              {edit === 'openingFuel' ? editBox() : (
                <div className="mt-1.5 flex items-end justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={valueCls}><CountUp value={openingFuel} decimals={decimals} /> <span className="text-sm font-bold">л</span></span>
                    {card?.opening_fuel_manual && <Badge tone="manual">вручную</Badge>}
                  </div>
                  {pencil('openingFuel', openingFuel, 'Изменить остаток на 1-е число')}
                </div>
              )}
            </div>

            <div className={tileCls}>
              <div className={labelCls}>Заправлено в автомобиль за отчётный месяц</div>
              {edit === 'filled' ? (
                <div className="mt-2 space-y-2">
                  {editBox()}
                  <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-[#c9bbb5]">
                    <input type="checkbox" className="w-4 h-4 accent-primary-600" checked={manualFilled || Boolean(card?.filled_manual)} onChange={(e) => setManualFilled(e.target.checked)} />
                    Зафиксировать вручную
                  </label>
                </div>
              ) : (
                <div className="mt-1.5 flex items-end justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={valueCls}><CountUp value={filledTotal} decimals={decimals} /> <span className="text-sm font-bold">л</span></span>
                    <Badge tone={card?.filled_manual ? 'manual' : 'muted'}>{card?.filled_manual ? 'вручную' : 'по выездам'}</Badge>
                  </div>
                  {pencil('filled', filledTotal, 'Изменить заправку за месяц')}
                </div>
              )}
              {card?.filled_manual && <div className="mt-1 text-[11px] text-gray-500 dark:text-[#b3a49e]">по выездам: {fmt(filledAuto)} л</div>}
            </div>

            <div className={tileCls}>
              <div className={labelCls}>Пробег за отчётный месяц</div>
              <div className="mt-1.5 flex items-end justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={valueCls}><CountUp value={kmTotal} decimals={0} /> <span className="text-sm font-bold">км</span></span>
                  </div>
                  <div className="mt-1 text-[11px] text-gray-500 dark:text-[#b3a49e]">
                    сумма «Пройдено км» по выездам
                  </div>
                  {/* Контроль по спидометру */}
                  {Number(closingOdometer) > 0 && Number(openingOdometer) > 0 && (
                    <div className={`mt-0.5 text-[11px] font-semibold ${Math.abs(odoDiff - kmTotal) < 1 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                      {Math.abs(odoDiff - kmTotal) < 1 ? '✓ сверяется со спидометром' : `спидометр: ${fmt(odoDiff, 0)} км`}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className={tileCls}>
              <div className={labelCls}>Показания спидометра</div>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <div>
                  <div className="text-[11px] text-gray-500 dark:text-[#b3a49e]">в начале мес.</div>
                  {edit === 'openingOdometer' ? (
                    <div className="mt-1 flex items-center gap-1">
                      <input type="number" inputMode="decimal" min="0" step="0.001" className="input !min-h-[40px] !px-2 !py-1.5" value={draft} autoFocus onChange={(e) => setDraft(e.target.value)} />
                      <button type="button" className="btn-primary !min-h-[40px] !px-2" onClick={saveDraft} disabled={busy}><Check size={16} /></button>
                      <button type="button" className="btn-secondary !min-h-[40px] !px-2" onClick={cancel}><X size={16} /></button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1">
                      <span className="text-lg font-extrabold leading-none text-gray-900 dark:text-[#faf6f4]"><CountUp value={openingOdometer} decimals={0} /></span>
                      {pencil('openingOdometer', openingOdometer, 'Изменить показания в начале месяца')}
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-[11px] text-gray-500 dark:text-[#b3a49e]">в конце мес.</div>
                  <div className="text-lg font-extrabold leading-none text-gray-900 dark:text-[#faf6f4]"><CountUp value={closingOdometer} decimals={0} /></div>
                </div>
              </div>
              <button
                type="button"
                className="mt-2 text-left text-[11px] font-semibold text-primary-700 underline disabled:opacity-50 dark:text-primary-300"
                disabled={busy || card === undefined}
                onClick={() => onSaveOpening({ scope: 'next', openingOdometer: closingOdometer })}
              >
                Зафиксировать как начало {monthLabel(shiftMonth(month, 1))}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-[#b3a49e]">
            <span className="inline-flex items-center gap-1">
              <Fuel size={13} /> Израсходовано за месяц: <CountUp value={card?.used_total ?? 0} decimals={decimals} suffix=" л" />
            </span>
            <span className="inline-flex items-center gap-1">
              <Route size={13} /> Пройдено: <CountUp value={kmTotal} decimals={0} suffix=" км" />
            </span>
            <span>Выездов: {card?.trips_count ?? 0}{card?.last_trip_date ? ` · последний ${card.last_trip_date.slice(8, 10)}.${card.last_trip_date.slice(5, 7)}.${card.last_trip_date.slice(0, 4)}` : ''}</span>
          </div>
        </div>
      )}
    </div>
  )
}
