import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, CalendarCheck, Clock, Fuel, Save, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Season, Vehicle, VehicleCard, VehicleCardTrip } from '@/types/database'
import { fetchPreviousState, monthLabel, seasonLabel, seasonOf } from '@/lib/vehicleCard'
import { usePrecision } from '@/hooks/usePrecision'

const WORK_PRESETS = ['Смена караула', 'Пожар', 'ПТУ', 'Занятия', 'ПТЗ', 'Прочее']

export type TripPayload = {
  trip_date: string
  work_description: string
  city_km: number
  highway_km: number
  pump_min: number
  no_pump_min: number
  shift_duty_min: number
  odometer: number
  odometer_start: number
  fuel_start: number
  fuel_start_manual: boolean
  fuel_filled: number
  season_override: Season | null
  fuel_left_manual?: boolean
  fuel_left?: number
}

type Props = {
  vehicle: Vehicle
  card: VehicleCard | undefined
  month: string
  editing: VehicleCardTrip | null
  canEdit: boolean
  busy: boolean
  onSubmit: (payload: TripPayload) => Promise<void>
  onCancelEdit: () => void
  onAddShiftDuty?: () => Promise<void>
}

const num = (v: string) => {
  const n = parseFloat(v)
  return Number.isFinite(n) ? n : 0
}

function defaultDate(month: string): string {
  const now = new Date()
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  if (month === current) {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  }
  return `${month}-01`
}

function splitDescription(description: string): { preset: string; place: string } {
  for (const p of WORK_PRESETS) {
    if (description === p) return { preset: p, place: '' }
    if (description.startsWith(p + ': ')) return { preset: p, place: description.slice(p.length + 2) }
  }
  return { preset: '', place: description }
}

export default function TripForm({
  vehicle,
  card,
  month,
  editing,
  canEdit,
  busy,
  onSubmit,
  onCancelEdit,
  onAddShiftDuty,
}: Props) {
  const { fmt } = usePrecision()

  const [date, setDate] = useState(() => defaultDate(month))
  const [preset, setPreset] = useState('Смена караула')
  const [place, setPlace] = useState('')
  const [cityKm, setCityKm] = useState('')
  const [highwayKm, setHighwayKm] = useState('')
  const [pumpMin, setPumpMin] = useState('')
  const [noPumpMin, setNoPumpMin] = useState('')
  const [shiftMin, setShiftMin] = useState('')
  const [odometer, setOdometer] = useState('')
  const [odoStart, setOdoStart] = useState('')
  const [filled, setFilled] = useState('')
  const [startFuel, setStartFuel] = useState('')
  const [startFuelEdited, setStartFuelEdited] = useState(false)
  const [manualLeftOn, setManualLeftOn] = useState(false)
  const [manualLeft, setManualLeft] = useState('')
  const [seasonOverride, setSeasonOverride] = useState<Season | null>(null)
  const [preview, setPreview] = useState<{ fuelUsed: number; orderId: string | null; season: Season | null } | null>(null)
  const [orderNumber, setOrderNumber] = useState<string | null>(null)

  const odoEndEditedRef = useRef(false)

  useEffect(() => {
    setDate((cur) => (cur.startsWith(month) ? cur : defaultDate(month)))
  }, [month])

  useEffect(() => {
    if (!editing) return
    const parts = splitDescription(editing.work_description || '')
    setDate(editing.trip_date)
    setPreset(parts.preset || parts.place)
    setPlace(parts.preset ? parts.place : '')
    setCityKm(String(editing.city_km ?? 0))
    setHighwayKm(String(editing.highway_km ?? 0))
    setPumpMin(String(editing.pump_min ?? 0))
    setNoPumpMin(String(editing.no_pump_min ?? 0))
    setShiftMin(String(editing.shift_duty_min ?? 0))
    setOdometer(String(editing.odometer ?? 0))
    setOdoStart(String(editing.odometer_start ?? editing.odometer ?? 0))
    setFilled(String(editing.fuel_filled ?? 0))
    setStartFuel(String(editing.fuel_start ?? 0))
    setStartFuelEdited(false)
    setSeasonOverride(editing.season_override ?? null)
    setManualLeftOn(Boolean(editing.fuel_left_manual))
    setManualLeft(editing.fuel_left_manual ? String(editing.fuel_left ?? 0) : '')
    odoEndEditedRef.current = true
  }, [editing])

  useEffect(() => {
    if (editing) return
    let cancelled = false
    async function load() {
      const prev = await fetchPreviousState(vehicle.id, date)
      if (cancelled) return
      setOdoStart(String(prev.odometer))
      if (!odoEndEditedRef.current) setOdometer(String(prev.odometer))
      setStartFuel(String(prev.fuel))
      setStartFuelEdited(false)
    }
    load()
    return () => {
      cancelled = true
    }
  }, [vehicle.id, date, editing])

  useEffect(() => {
    if (!date) {
      setPreview(null)
      return
    }
    const timer = setTimeout(async () => {
      const { data, error } = await supabase.rpc('calculate_fuel_used', {
        p_vehicle_id: vehicle.id,
        p_trip_date: date,
        p_city_km: num(cityKm),
        p_highway_km: num(highwayKm),
        p_pump_min: num(pumpMin),
        p_no_pump_min: num(noPumpMin),
        p_shift_min: num(shiftMin),
        p_season: seasonOverride,
      })
      if (error) {
        console.warn('calculate_fuel_used:', error)
        setPreview(null)
        return
      }
      const calc = (Array.isArray(data) ? data[0] : data) as
        | { fuel_used: number; order_id: string | null; season: Season | null }
        | null
      setPreview({
        fuelUsed: Number(calc?.fuel_used ?? 0),
        orderId: calc?.order_id ?? null,
        season: calc?.season ?? null,
      })
    }, 400)
    return () => clearTimeout(timer)
  }, [vehicle.id, date, cityKm, highwayKm, pumpMin, noPumpMin, shiftMin, seasonOverride])

  useEffect(() => {
    const id = preview?.orderId
    if (!id) {
      setOrderNumber(null)
      return
    }
    let cancelled = false
    supabase
      .from('fuel_orders')
      .select('order_number')
      .eq('id', id)
      .single()
      .then(({ data }) => {
        if (!cancelled) setOrderNumber((data as { order_number: string } | null)?.order_number ?? null)
      })
    return () => {
      cancelled = true
    }
  }, [preview?.orderId])

  const totalKm = num(cityKm) + num(highwayKm)
  const usedVal = preview?.fuelUsed ?? 0
  const startVal = num(startFuel)
  // БЕЗ округления — как в БД (NUMERIC без ограничений)
  const calcLeft = startVal + num(filled) - usedVal
  const odoStartNum = parseFloat(odoStart)
  const odoEndNum = parseFloat(odometer)
  const odoError = !Number.isNaN(odoStartNum) && !Number.isNaN(odoEndNum) && odoEndNum < odoStartNum
  const distanceByOdo =
    !Number.isNaN(odoStartNum) && !Number.isNaN(odoEndNum) ? odoEndNum - odoStartNum : 0

  const warnings = useMemo(() => {
    const w: string[] = []
    if (odoError) w.push('Спидометр «на конец» меньше, чем «на начало».')
    if (distanceByOdo > 2000) w.push(`Очень большой пробег за выезд (${distanceByOdo.toFixed(0)} км).`)
    const mins = num(pumpMin) + num(noPumpMin) + num(shiftMin)
    if (mins > 600) w.push(`Слишком много минут (${mins}).`)
    if (calcLeft < 0) w.push(`Расход больше топлива: остаток уйдёт в минус (${calcLeft.toFixed(3)} л).`)
    if (preview && !preview.orderId && (totalKm > 0 || mins > 0))
      w.push('Не найден приказ/норма для этой машины на дату — расход может быть 0.')
    if (seasonOverride && seasonOverride !== seasonOf(date))
      w.push(`Сезон выбран вручную (${seasonLabel(seasonOverride)}), а дата относится к ${seasonLabel(seasonOf(date))}.`)
    if (manualLeftOn) w.push('Включён ручной замер остатка: следующие выезды будут считаться от него.')
    return w
  }, [odoError, distanceByOdo, pumpMin, noPumpMin, shiftMin, calcLeft, preview, totalKm, seasonOverride, date, manualLeftOn])

  const shiftNorm = vehicle.shift_minutes ?? 0

  const addShiftDuty = () => {
    if (shiftNorm <= 0) return
    setShiftMin(String(num(shiftMin) + shiftNorm))
  }

  const clearMinutes = () => {
    setPumpMin('')
    setNoPumpMin('')
    setShiftMin('')
  }

  const workDescription = place ? `${preset}: ${place}` : preset

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canEdit) return
    if (!date) return
    if (!workDescription.trim()) return
    if (odometer === '' || odoStart === '' || odoError) return
    if (startFuel === '') return
    if (manualLeftOn && (isNaN(parseFloat(manualLeft)) || parseFloat(manualLeft) < 0)) return

    const payload: TripPayload = {
      trip_date: date,
      work_description: workDescription.trim(),
      city_km: num(cityKm),
      highway_km: num(highwayKm),
      pump_min: num(pumpMin),
      no_pump_min: num(noPumpMin),
      shift_duty_min: num(shiftMin),
      odometer: num(odometer),
      odometer_start: num(odoStart),
      fuel_start: num(startFuel),
      fuel_start_manual: startFuelEdited,
      fuel_filled: num(filled),
      season_override: seasonOverride,
    }
    if (manualLeftOn) {
      payload.fuel_left_manual = true
      payload.fuel_left = parseFloat(manualLeft)
    }
    await onSubmit(payload)
  }

  return (
    <form onSubmit={handleSubmit} className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-gray-800 dark:text-[#f1e9e5]">
          {editing ? 'Правка выезда' : 'Новый выезд'}
        </h3>
        {editing && (
          <button type="button" className="btn-secondary !min-h-[40px] !py-1.5" onClick={onCancelEdit}>
            <X size={16} /> Отмена правки
          </button>
        )}
      </div>

      {/* Блок быстрого заполнения — только в режиме "Новый выезд" */}
      {!editing && onAddShiftDuty && canEdit && (
        <div className="rounded-xl border-2 border-dashed border-primary-300 bg-primary-50 p-4 dark:border-[#5a2523] dark:bg-[#351615]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex-1">
              <div className="flex items-center gap-2 text-sm font-bold text-primary-900 dark:text-[#ffd4cc]">
                <CalendarCheck size={18} />
                Быстрое заполнение
              </div>
              <p className="mt-1 text-xs text-gray-600 dark:text-[#b3a49e]">
                Автоматически создаст запись «Смена караула» на сегодня для всех машин вашего подразделения.
                Удобно в начале рабочего дня.
              </p>
            </div>
            <button
              type="button"
              className="btn-primary !min-h-[44px] whitespace-nowrap"
              onClick={onAddShiftDuty}
            >
              <CalendarCheck size={18} />
              Проставить смену караула на сегодня
            </button>
          </div>
        </div>
      )}

      {card && (
        <p className="text-xs text-gray-500 dark:text-[#b3a49e]">
          За {monthLabel(month)} по этой машине: выездов {card.trips_count} · расход {fmt(card.used_total)} л ·
          остаток в баке {fmt(card.closing_fuel)} л · пройдено {fmt(card.km_total, 0)} км
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className="label">Дата выезда *</label>
          <input
            type="date"
            className="input"
            value={date}
            onChange={(e) => {
              setDate(e.target.value)
              odoEndEditedRef.current = false
            }}
            required
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Характер выезда и место работы *</label>
          <div className="flex flex-wrap gap-2">
            {WORK_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPreset(p)}
                className={`min-h-[40px] rounded-lg px-3 py-2 text-sm font-medium transition ${
                  preset === p
                    ? 'bg-primary-700 text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <input
            type="text"
            className="input mt-2"
            placeholder="Место работы / адрес (необязательно)"
            value={place}
            onChange={(e) => setPlace(e.target.value)}
          />
        </div>
      </div>

      <div>
        <label className="label">Пройдено км.</label>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.001"
              className="input"
              placeholder="0"
              value={cityKm}
              onChange={(e) => setCityKm(e.target.value)}
              aria-label="Километры по городу"
            />
            <div className="mt-1 text-[11px] text-gray-500 dark:text-[#b3a49e]">по городу</div>
          </div>
          <div>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.001"
              className="input"
              placeholder="0"
              value={highwayKm}
              onChange={(e) => setHighwayKm(e.target.value)}
              aria-label="Километры за городом"
            />
            <div className="mt-1 text-[11px] text-gray-500 dark:text-[#b3a49e]">за городом</div>
          </div>
          <div className="col-span-2">
            <input
              type="number"
              readOnly
              tabIndex={-1}
              className="input bg-stone-100 font-bold"
              value={totalKm || ''}
              placeholder="0"
              aria-label="Всего пройдено километров"
            />
            <div className="mt-1 text-[11px] text-gray-500 dark:text-[#b3a49e]">всего за выезд</div>
          </div>
        </div>
      </div>

      <div>
        <label className="label">Работа пожарного автомобиля</label>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.001"
              className="input"
              placeholder="0"
              value={pumpMin}
              onChange={(e) => setPumpMin(e.target.value)}
              aria-label="Минуты с насосом"
            />
            <div className="mt-1 text-[11px] text-gray-500 dark:text-[#b3a49e]">с насосом, мин</div>
          </div>
          <div>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.001"
              className="input"
              placeholder="0"
              value={noPumpMin}
              onChange={(e) => setNoPumpMin(e.target.value)}
              aria-label="Минуты без насоса"
            />
            <div className="mt-1 text-[11px] text-gray-500 dark:text-[#b3a49e]">без насоса, мин</div>
          </div>
          <div>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.001"
              className="input"
              placeholder="0"
              value={shiftMin}
              onChange={(e) => setShiftMin(e.target.value)}
              aria-label="Минуты при смене караула"
            />
            <div className="mt-1 text-[11px] text-gray-500 dark:text-[#b3a49e]">смена караула, мин</div>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {shiftNorm > 0 && (
            <button
              type="button"
              onClick={addShiftDuty}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-primary-700 px-3 py-2 text-sm font-semibold text-white hover:bg-primary-800"
            >
              <Clock size={16} /> + Смена караула ({shiftNorm} мин)
            </button>
          )}
          <button
            type="button"
            onClick={clearMinutes}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-gray-100 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]"
          >
            Очистить минуты
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <label className="label">Спидометр в начале</label>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.001"
            className={`input ${odoError ? 'border-primary-500' : ''}`}
            value={odoStart}
            onChange={(e) => setOdoStart(e.target.value)}
          />
        </div>
        <div>
          <label className="label">Спидометр в конце *</label>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.001"
            className={`input ${odoError ? 'border-primary-500' : ''}`}
            value={odometer}
            onChange={(e) => {
              setOdometer(e.target.value)
              odoEndEditedRef.current = true
            }}
            required
          />
        </div>
        <div>
          <label className="label">Остаток на начало, л</label>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.001"
            className="input"
            value={startFuel}
            onChange={(e) => {
              setStartFuel(e.target.value)
              setStartFuelEdited(true)
            }}
          />
        </div>
        <div>
          <label className="label">Заправлено, л</label>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.001"
            className="input"
            placeholder="0"
            value={filled}
            onChange={(e) => setFilled(e.target.value)}
          />
        </div>
      </div>

      {odoError && (
        <p className="flex items-center gap-1 text-sm font-semibold text-primary-700">
          <AlertCircle size={16} /> Конец не может быть меньше начала.
        </p>
      )}

      <div>
        <label className="label">Нормы расхода (сезон)</label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSeasonOverride(null)}
            className={`min-h-[40px] rounded-lg px-3 py-2 text-sm font-medium ${
              seasonOverride === null
                ? 'bg-primary-700 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'
            }`}
          >
            Авто по дате
          </button>
          <button
            type="button"
            onClick={() => setSeasonOverride('winter')}
            className={`min-h-[40px] rounded-lg px-3 py-2 text-sm font-medium ${
              seasonOverride === 'winter'
                ? 'bg-sky-600 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'
            }`}
          >
            Зима
          </button>
          <button
            type="button"
            onClick={() => setSeasonOverride('summer')}
            className={`min-h-[40px] rounded-lg px-3 py-2 text-sm font-medium ${
              seasonOverride === 'summer'
                ? 'bg-amber-500 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'
            }`}
          >
            Лето
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-primary-100 bg-primary-50 p-3 dark:border-[#5a2523] dark:bg-[#351615]">
        <div className="flex items-center gap-2 text-sm font-semibold text-primary-900 dark:text-[#ffd4cc]">
          <Fuel size={16} /> Расчёт по нормам
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg bg-white p-2 dark:bg-[#1e1a18]">
            <div className="text-[11px] text-gray-500 dark:text-[#b3a49e]">Норма</div>
            <div className="text-sm font-bold text-gray-800 dark:text-[#f1e9e5]">
              {preview?.orderId
                ? `${preview.season === 'winter' ? 'зимняя' : 'летняя'}${orderNumber ? ` · приказ ${orderNumber}` : ''}`
                : 'нет приказа'}
            </div>
          </div>
          <div className="rounded-lg bg-white p-2 dark:bg-[#1e1a18]">
            <div className="text-[11px] text-gray-500 dark:text-[#b3a49e]">Расход</div>
            <div className="text-sm font-bold text-primary-700 dark:text-[#ffa294]">{fmt(usedVal)} л</div>
          </div>
          <div className="rounded-lg bg-white p-2 dark:bg-[#1e1a18]">
            <div className="text-[11px] text-gray-500 dark:text-[#b3a49e]">Заправлено</div>
            <div className="text-sm font-bold text-gray-800 dark:text-[#f1e9e5]">{fmt(num(filled))} л</div>
          </div>
          <div
            className={`rounded-lg p-2 ${
              calcLeft < 0 ? 'bg-red-50 dark:bg-[#3a1515]' : 'bg-white dark:bg-[#1e1a18]'
            }`}
          >
            <div className="text-[11px] text-gray-500 dark:text-[#b3a49e]">Остаток в баке</div>
            <div
              className={`text-sm font-bold ${
                calcLeft < 0 ? 'text-red-700' : 'text-green-700 dark:text-[#86efac]'
              }`}
            >
              {fmt(manualLeftOn && manualLeft !== '' ? parseFloat(manualLeft) : calcLeft)} л
            </div>
          </div>
        </div>
        {warnings.length > 0 && (
          <div className="mt-2 space-y-1 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-[#3a2a12] dark:text-[#ffdb92]">
            {warnings.map((w, i) => (
              <div key={i}>• {w}</div>
            ))}
          </div>
        )}
      </div>

      <label className="flex cursor-pointer select-none items-center gap-3 rounded-xl bg-stone-100 px-4 py-3 dark:bg-[#241f1c]">
        <input
          type="checkbox"
          className="w-5 h-5 accent-primary-600"
          checked={manualLeftOn}
          onChange={(e) => {
            setManualLeftOn(e.target.checked)
            if (!e.target.checked) setManualLeft('')
          }}
        />
        <span className="text-sm font-semibold">
          Скорректировать «Остаток в баке автомобиля» вручную (по замеру)
        </span>
      </label>

      {manualLeftOn && (
        <div>
          <label className="label">Фактический остаток в баке, л *</label>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.001"
            className="input"
            value={manualLeft}
            onChange={(e) => setManualLeft(e.target.value)}
            placeholder={fmt(calcLeft)}
            required
          />
          <p className="mt-1.5 text-sm text-gray-500 dark:text-[#b3a49e]">
            По расчёту: {fmt(calcLeft)} л. Следующие выезды будут считаться от введённого остатка.
          </p>
        </div>
      )}

      {!canEdit && (
        <p className="rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-600 dark:bg-[#241f1c] dark:text-[#c9bbb5]">
          Нет прав на запись по этому подразделению (режим просмотра).
        </p>
      )}

      <button
        type="submit"
        className="btn-primary w-full sm:w-auto sm:min-w-[220px]"
        disabled={busy || !canEdit || odoError}
      >
        <Save size={20} /> {busy ? 'Сохранение...' : editing ? 'Сохранить правку' : 'Сохранить в карточку'}
      </button>
    </form>
  )
}
