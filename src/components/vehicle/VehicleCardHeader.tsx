import { useState } from 'react'
import { Check, Fuel, Pencil, X, Hash } from 'lucide-react'
import type { MonthOpeningSave, Vehicle, VehicleCard } from '@/types/database'
import { monthLabel, normalizePlate, shiftMonth } from '@/lib/vehicleCard'
import { usePrecision } from '@/hooks/usePrecision'

type Props = {
  vehicle: Vehicle
  card: VehicleCard | undefined
  month: string
  busy: boolean
  onSaveOpening: (payload: MonthOpeningSave) => Promise<void>
}

type EditKey = 'openingFuel' | 'filled' | 'closingFuel' | 'openingOdometer' | null

function Badge({ children, tone = 'muted' }: { children: React.ReactNode; tone?: 'muted' | 'manual' }) {
  const cls =
    tone === 'manual'
      ? 'bg-amber-100 text-amber-800 dark:bg-[#4a3514] dark:text-[#ffdb92]'
      : 'bg-gray-100 text-gray-500 dark:bg-[#2b2521] dark:text-[#9b8c86]'
  return (
    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${cls}`}>
      {children}
    </span>
  )
}

export default function VehicleCardHeader({ vehicle, card, month, busy, onSaveOpening }: Props) {
  const { decimals, toggle } = usePrecision()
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

  const startEdit = (key: EditKey, value: number) => {
    setEdit(key)
    setDraft(String(value))
    setManualFilled(false)
  }

  const cancel = () => {
    setEdit(null)
    setDraft('')
  }

  const save = async (payload: MonthOpeningSave) => {
    await onSaveOpening(payload)
    cancel()
  }

  const saveDraft = async () => {
    const value = parseFloat(draft)
    if (!Number.isFinite(value) || value < 0) return
    if (edit === 'openingFuel') await save({ scope: 'current', openingFuel: value })
    else if (edit === 'openingOdometer') await save({ scope: 'current', openingOdometer: value })
    else if (edit === 'closingFuel') await save({ scope: 'next', openingFuel: value })
    else if (edit === 'filled')
      await save({
        scope: 'current',
        monthFuelFilled: value,
        monthFuelFilledManual: manualFilled || Boolean(card?.filled_manual),
      })
  }

  const tileCls = 'rounded-xl border border-gray-100 bg-gray-50 p-3 dark:border-[#332c29] dark:bg-[#241f1c]'
  const labelCls = 'text-xs leading-tight text-gray-500 dark:text-[#b3a49e]'
  const valueCls = 'text-xl font-extrabold leading-none text-gray-900 dark:text-[#faf6f4]'

  const editBox = () => (
    <div className="mt-2 flex items-center gap-2">
      <input
        type="number"
        inputMode="decimal"
        min="0"
        step="0.001"
        className="input !min-h-[44px] !py-2"
        value={draft}
        autoFocus
        onChange={(e) => setDraft(e.target.value)}
      />
      <button type="button" className="btn-primary !min-h-[44px] !px-3" onClick={saveDraft} disabled={busy}>
        <Check size={18} />
      </button>
      <button type="button" className="btn-secondary !min-h-[44px] !px-3" onClick={cancel}>
        <X size={18} />
      </button>
    </div>
  )

  const pencil = (key: EditKey, value: number, title: string) => (
    <button
      type="button"
      className="rounded-lg p-2 text-gray-500 hover:bg-white hover:text-primary-700 dark:text-[#9b8c86] dark:hover:bg-[#2b2521]"
      onClick={() => startEdit(key, value)}
      title={title}
    >
      <Pencil size={16} />
    </button>
  )

  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-lg font-extrabold leading-tight text-gray-900 dark:text-[#faf6f4]">
            {normalizePlate(vehicle.plate)}
          </div>
          <div className="text-sm text-gray-600 dark:text-[#c9bbb5]">
            {vehicle.brand}
            {vehicle.vehicle_type ? ` · ${vehicle.vehicle_type}` : ''}
            {vehicle.unit?.name ? ` · ${vehicle.unit.name}` : ''}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {vehicle.fuel_type && <Badge>{vehicle.fuel_type}</Badge>}
          {vehicle.tank_capacity != null && (
            <Badge>бак {fmt(Number(vehicle.tank_capacity), 0)} л</Badge>
          )}
          <Badge>{monthLabel(month)}</Badge>
          <button
            type="button"
            onClick={toggle}
            className="inline-flex items-center gap-1.5 rounded-lg border-2 border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 hover:border-blue-400 dark:border-blue-600 dark:bg-blue-900/30 dark:text-blue-300 dark:hover:bg-blue-900/50 transition-colors"
            title="Переключить точность отображения литров: сотые (0.00) или тысячные (0.000)"
          >
            <Hash size={14} />
            <span>Точность: {decimals === 2 ? '0.00' : '0.000'} л</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className={tileCls}>
          <div className={labelCls}>Остаток топлива на 1-е число отчётного месяца</div>
          {edit === 'openingFuel' ? (
            editBox()
          ) : (
            <div className="mt-1.5 flex items-end justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={valueCls}>
                  {fmt(openingFuel)} <span className="text-sm font-bold">л</span>
                </span>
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
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-primary-600"
                  checked={manualFilled || Boolean(card?.filled_manual)}
                  onChange={(e) => setManualFilled(e.target.checked)}
                />
                Зафиксировать вручную (не пересчитывать по выездам)
              </label>
            </div>
          ) : (
            <div className="mt-1.5 flex items-end justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={valueCls}>
                  {fmt(filledTotal)} <span className="text-sm font-bold">л</span>
                </span>
                <Badge tone={card?.filled_manual ? 'manual' : 'muted'}>
                  {card?.filled_manual ? 'вручную' : 'по выездам'}
                </Badge>
              </div>
              {pencil('filled', filledTotal, 'Изменить заправку за месяц')}
            </div>
          )}
          {card?.filled_manual && (
            <div className="mt-1 text-[11px] text-gray-500 dark:text-[#b3a49e]">
              по выездам: {fmt(filledAuto)} л
            </div>
          )}
        </div>

        <div className={tileCls}>
          <div className={labelCls}>Остаток в автомобиле на 1-е число следующего месяца</div>
          {edit === 'closingFuel' ? (
            editBox()
          ) : (
            <div className="mt-1.5 flex items-end justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={valueCls}>
                    {fmt(closingFuel)} <span className="text-sm font-bold">л</span>
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-gray-500 dark:text-[#b3a49e]">
                  станет началом {monthLabel(shiftMonth(month, 1))}
                </div>
              </div>
              {pencil('closingFuel', closingFuel, 'Зафиксировать как начало следующего месяца')}
            </div>
          )}
        </div>

        <div className={tileCls}>
          <div className={labelCls}>Показания спидометра</div>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            <div>
              <div className="text-[11px] text-gray-500 dark:text-[#b3a49e]">в начале мес.</div>
              {edit === 'openingOdometer' ? (
                <div className="mt-1 flex items-center gap-1">
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.001"
                    className="input !min-h-[40px] !px-2 !py-1.5"
                    value={draft}
                    autoFocus
                    onChange={(e) => setDraft(e.target.value)}
                  />
                  <button type="button" className="btn-primary !min-h-[40px] !px-2" onClick={saveDraft} disabled={busy}>
                    <Check size={16} />
                  </button>
                  <button type="button" className="btn-secondary !min-h-[40px] !px-2" onClick={cancel}>
                    <X size={16} />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1">
                  <span className="text-lg font-extrabold leading-none text-gray-900 dark:text-[#faf6f4]">
                    {fmt(openingOdometer, 0)}
                  </span>
                  {pencil('openingOdometer', openingOdometer, 'Изменить показания в начале месяца')}
                </div>
              )}
            </div>
            <div>
              <div className="text-[11px] text-gray-500 dark:text-[#b3a49e]">в конце мес.</div>
              <div className="text-lg font-extrabold leading-none text-gray-900 dark:text-[#faf6f4]">
                {fmt(closingOdometer, 0)}
              </div>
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
          <Fuel size={13} /> Израсходовано за месяц: {fmt(card?.used_total ?? 0)} л
        </span>
        <span>Пройдено: {fmt(card?.km_total ?? 0, 0)} км</span>
        <span>
          Выездов: {card?.trips_count ?? 0}
          {card?.last_trip_date
            ? ` · последний ${card.last_trip_date.slice(8, 10)}.${card.last_trip_date.slice(5, 7)}.${card.last_trip_date.slice(0, 4)}`
            : ''}
        </span>
      </div>
    </div>
  )
}
