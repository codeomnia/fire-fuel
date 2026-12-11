import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Clock, Fuel, Save, X, Plus } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Season, Vehicle, VehicleCard, VehicleCardTrip } from '@/types/database'
import { fetchPreviousState, monthLabel, seasonLabel, seasonOf } from '@/lib/vehicleCard'
import { usePrecision } from '@/hooks/usePrecision'

const WORK_PRESETS = [
  { id: 'shift', label: 'Смена караула', autoFill: true },
  { id: 'fire', label: 'Пожар', autoFill: false },
  { id: 'ptu', label: 'ПТУ', autoFill: false },
  { id: 'training', label: 'Занятия', autoFill: false },
  { id: 'ptz', label: 'ПТЗ', autoFill: false },
  { id: 'other', label: 'Прочее', autoFill: false },
]

const PRESET_LABELS: Record<string, string> = {
  shift: 'Смена караула',
  fire: 'Пожар',
  ptu: 'ПТУ',
  training: 'Занятия',
  ptz: 'ПТЗ',
  other: 'Прочее',
}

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
  for (const [key, label] of Object.entries(PRESET_LABELS)) {
    if (description === label) return { preset: key, place: '' }
    if (description.startsWith(label + ': ')) return { preset: key, place: description.slice(label.length + 2) }
  }
  return { preset: 'other', place: description }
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
}: Props) {
  const { decimals } = usePrecision()
  const fmt = (v: number | null | undefined, d?: number) => {
    const n = Number(v ?? 0)
    return n.toLocaleString('ru-RU', { minimumFractionDigits: d ?? decimals, maximumFractionDigits: d ?? decimals })
  }

  const [date, setDate] = useState(() => defaultDate(month))
  const [preset, setPreset] = useState('shift')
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

  const shiftNorm = vehicle.shift_minutes ?? 0

  useEffect(() => {
    setDate((cur) => (cur.startsWith(month) ? cur : defaultDate(month)))
  }, [month])

  // Автозаполнение при выборе "Смена караула"
  const handlePresetChange = (newPreset: string) => {
    setPreset(newPreset)
    const presetInfo = WORK_PRESETS.find((p) => p.id === newPreset)
    if (presetInfo?.autoFill && shiftNorm > 0 && !editing) {
      setShiftMin(String(shiftNorm))
    } else if (!editing) {
      setShiftMin('')
    }
  }

  useEffect(() => {
    if (!editing) return
    const parts = splitDescription(editing.work_description || '')
    setDate(editing.trip_date)
    setPreset(parts.preset || 'other')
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
    }, 300)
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
  const calcLeft = Math.round((startVal + num(filled) - usedVal) * 100) / 100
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
    if (calcLeft < 0) w.push(`Расход больше топлива: остаток уйдёт в минус (${calcLeft.toFixed(2)} л).`)
    if (preview && !preview.orderId && (totalKm > 0 || mins > 0))
      w.push('Не найден приказ/норма для этой машины на дату — расход может быть 0.')
    if (seasonOverride && seasonOverride !== seasonOf(date))
      w.push(`Сезон выбран вручную (${seasonLabel(seasonOverride)}), а дата относится к ${seasonLabel(seasonOf(date))}.`)
    if (manualLeftOn) w.push('Включён ручной замер остатка: следующие выезды будут считаться от него.')
    return w
  }, [odoError, distanceByOdo, pumpMin, noPumpMin, shiftMin, calcLeft, preview, totalKm, seasonOverride, date, manualLeftOn])

  const workDescription = place ? `${PRESET_LABELS[preset] ?? preset}: ${place}` : PRESET_LABELS[preset] ?? preset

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

  const inputCls = 'input !min-h-[40px] !py-1.5 !text-sm'
  const labelCls = 'label !mb-1 !text-xs'

  return (
    <form onSubmit={handleSubmit} className="sticky top-0 z-10 bg-white dark:bg-[#1e1a18] border-b-2 border-primary-200 dark:border-primary-800 shadow-lg">
      <div className="p-3 sm:p-4 space-y-3">
        {/* Заголовок формы */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-gray-900 dark:text-[#faf6f4] text-base">
              {editing ? '✏️ Правка выезда' : '➕ Новый выезд'}
            </h3>
            {editing && (
              <span className="text-xs text-gray-500 dark:text-[#b3a49e]">
                (кликните по другой строке или "Отмена" для нового выезда)
              </span>
            )}
          </div>
          {editing && (
            <button type="button" className="btn-secondary !min-h-[36px] !py-1 !text-sm" onClick={onCancelEdit}>
              <X size={14} /> Отмена
            </button>
          )}
        </div>

        {/* Строка 1: Дата, Характер, Место */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <div className="sm:col-span-2">
            <label className={labelCls}>Дата *</label>
            <input
              type="date"
              className={inputCls}
              value={date}
              onChange={(e) => {
                setDate(e.target.value)
                odoEndEditedRef.current = false
              }}
              required
            />
          </div>
          <div className="sm:col-span-10">
            <label className={labelCls}>Характер выезда *</label>
            <div className="flex flex-wrap gap-1.5">
              {WORK_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handlePresetChange(p.id)}
                  className={`min-h-[36px] rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    preset === p.id
                      ? 'bg-primary-700 text-white shadow-sm'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'
                  }`}
                >
                  {p.autoFill && shiftNorm > 0 && !editing && (
                    <span className="mr-1 text-[10px] opacity-75">({shiftNorm} мин)</span>
                  )}
                  {p.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              className="input mt-1.5 !min-h-[36px]"
              placeholder="Место работы / адрес (необязательно)"
              value={place}
              onChange={(e) => setPlace(e.target.value)}
            />
          </div>
        </div>

        {/* Строка 2: Км, Минуты, Спидометр, Заправка, Кнопка */}
        <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
          <div className="sm:col-span-1">
            <label className={labelCls}>Город, км</label>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.001"
              className={inputCls}
              placeholder="0"
              value={cityKm}
              onChange={(e) => setCityKm(e.target.value)}
            />
          </div>
          <div className="sm:col-span-1">
            <label className={labelCls}>Загород, км</label>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.001"
              className={inputCls}
              placeholder="0"
              value={highwayKm}
              onChange={(e) => setHighwayKm(e.target.value)}
            />
          </div>
          <div className="sm:col-span-1">
            <label className={labelCls}>Насос, мин</label>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.001"
              className={inputCls}
              placeholder="0"
              value={pumpMin}
              onChange={(e) => setPumpMin(e.target.value)}
            />
          </div>
          <div className="sm:col-span-1">
            <label className={labelCls}>Без нас., мин</label>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.001"
              className={inputCls}
              placeholder="0"
              value={noPumpMin}
              onChange={(e) => setNoPumpMin(e.target.value)}
            />
          </div>
          <div className="sm:col-span-1">
            <label className={labelCls}>Смена, мин</label>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.001"
              className={inputCls}
              placeholder="0"
              value={shiftMin}
              onChange={(e) => setShiftMin(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Спидометр *</label>
            <div className="flex gap-1">
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.001"
                className={`${inputCls} flex-1 ${odoError ? 'border-primary-500' : ''}`}
                value={odoStart}
                onChange={(e) => setOdoStart(e.target.value)}
                placeholder="начало"
              />
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.001"
                className={`${inputCls} flex-1 ${odoError ? 'border-primary-500' : ''}`}
                value={odometer}
                onChange={(e) => {
                  setOdometer(e.target.value)
                  odoEndEditedRef.current = true
                }}
                placeholder="конец"
                required
              />
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Заправлено, л</label>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.001"
              className={inputCls}
              placeholder="0"
              value={filled}
              onChange={(e) => setFilled(e.target.value)}
            />
          </div>
          <div className="sm:col-span-3 flex items-end">
            <button
              type="submit"
              className="btn-primary w-full !min-h-[40px] !text-sm font-bold"
              disabled={busy || !canEdit || odoError}
            >
              <Save size={16} className="mr-1.5" />
              {busy ? 'Сохранение...' : editing ? 'Сохранить правку' : 'Сохранить выезд'}
            </button>
          </div>
        </div>

        {/* Предпросмотр расчёта */}
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <div className="flex items-center gap-1.5 text-gray-600 dark:text-[#c9bbb5]">
            <Fuel size={14} />
            <span>Расход:</span>
            <span className="font-bold text-primary-700 dark:text-[#ffa294]">{fmt(usedVal)} л</span>
          </div>
          <div className="flex items-center gap-1.5 text-gray-600 dark:text-[#c9bbb5]">
            <span>→ Остаток:</span>
            <span className={`font-bold ${calcLeft < 0 ? 'text-red-600' : 'text-green-700 dark:text-[#86efac]'}`}>
              {fmt(manualLeftOn && manualLeft !== '' ? parseFloat(manualLeft) : calcLeft)} л
            </span>
          </div>
          {preview?.orderId && orderNumber && (
            <span className="text-xs text-gray-500 dark:text-[#9b8c86]">
              (приказ {orderNumber}, {preview.season === 'winter' ? 'зима' : 'лето'})
            </span>
          )}
          {odoError && (
            <span className="flex items-center gap-1 text-sm font-semibold text-red-600">
              <AlertCircle size={14} /> Спидометр «конец» меньше «начала»
            </span>
          )}
        </div>

        {/* Ручной замер остатка (сворачиваемый) */}
        <details className="text-sm">
          <summary className="cursor-pointer text-xs text-gray-500 hover:text-gray-700 dark:text-[#9b8c86] dark:hover:text-[#b3a49e]">
            ⚙️ Дополнительные настройки (ручной замер остатка, сезон)
          </summary>
          <div className="mt-2 space-y-2 pt-2 border-t border-gray-200 dark:border-[#332c29]">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSeasonOverride(null)}
                className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-medium ${
                  seasonOverride === null
                    ? 'bg-primary-700 text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'
                }`}
              >
                Сезон: авто
              </button>
              <button
                type="button"
                onClick={() => setSeasonOverride('winter')}
                className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-medium ${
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
                className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-medium ${
                  seasonOverride === 'summer'
                    ? 'bg-amber-500 text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'
                }`}
              >
                Лето
              </button>
            </div>
            <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-gray-600 dark:text-[#c9bbb5]">
              <input
                type="checkbox"
                className="w-4 h-4 accent-primary-600"
                checked={manualLeftOn}
                onChange={(e) => {
                  setManualLeftOn(e.target.checked)
                  if (!e.target.checked) setManualLeft('')
                }}
              />
              Ручной замер остатка (по факту в баке)
            </label>
            {manualLeftOn && (
              <div className="flex items-center gap-2">
                <label className="text-xs">Фактический остаток, л:</label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.001"
                  className="input !min-h-[32px] !py-1 w-32"
                  value={manualLeft}
                  onChange={(e) => setManualLeft(e.target.value)}
                  placeholder={fmt(calcLeft)}
                  required
                />
              </div>
            )}
          </div>
        </details>

        {warnings.length > 0 && (
          <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-[#3a2a12] dark:text-[#ffdb92]">
            {warnings.map((w, i) => (
              <div key={i}>⚠️ {w}</div>
            ))}
          </div>
        )}
      </div>
    </form>
  )
}
