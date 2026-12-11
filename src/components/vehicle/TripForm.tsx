import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Fuel, X, Zap, Calendar, ChevronLeft, ChevronRight, Hash, MapPin, Gauge, Timer, Route } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Season, Vehicle, VehicleCard, VehicleCardTrip } from '@/types/database'
import { fetchPreviousState, monthLabel, shiftMonth } from '@/lib/vehicleCard'
import { usePrecision } from '@/hooks/usePrecision'

const WORK_PRESETS = [
  { id: 'shift', label: 'Смена караула', autoFill: true, icon: '🔄' },
  { id: 'fire', label: 'Пожар', autoFill: false, icon: '🔥' },
  { id: 'ptu', label: 'ПТУ', autoFill: false, icon: '📋' },
  { id: 'training', label: 'Занятия', autoFill: false, icon: '🎓' },
  { id: 'ptz', label: 'ПТЗ', autoFill: false, icon: '🧯' },
  { id: 'other', label: 'Прочее', autoFill: false, icon: '📌' },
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
  onOpenBatchShift?: () => void
  onChangeMonth?: (month: string) => void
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

function Field({ icon: Icon, label, required, children }: {
  icon?: any
  label: string
  required?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col">
      <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-[#c9bbb5] mb-1.5 whitespace-nowrap">
        {Icon && <Icon size={13} className="text-gray-500 dark:text-[#9b8c86]" />}
        {label}
        {required && <span className="text-primary-600">*</span>}
      </label>
      {children}
    </div>
  )
}

export default function TripForm({
  vehicle,
  month,
  editing,
  canEdit,
  busy,
  onSubmit,
  onCancelEdit,
  onOpenBatchShift,
  onChangeMonth,
}: Props) {
  const { decimals, toggle } = usePrecision()
  const fmt = (v: number | null | undefined, d?: number) => {
    const n = Number(v ?? 0)
    return n.toLocaleString('ru-RU', { minimumFractionDigits: d ?? decimals, maximumFractionDigits: d ?? decimals })
  }

  const shiftNorm = vehicle.shift_minutes ?? 0

  const [date, setDate] = useState(() => defaultDate(month))
  const [preset, setPreset] = useState('shift')
  const [place, setPlace] = useState('')
  const [km, setKm] = useState('')
  const [pumpMin, setPumpMin] = useState('')
  const [noPumpMin, setNoPumpMin] = useState('')
  const [shiftMin, setShiftMin] = useState(() => (shiftNorm > 0 ? String(shiftNorm) : ''))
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
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'success'>('idle')
  const [autoFillFlash, setAutoFillFlash] = useState(false)

  const odoEndEditedRef = useRef(false)

  useEffect(() => {
    setDate((cur) => (cur.startsWith(month) ? cur : defaultDate(month)))
  }, [month])

  useEffect(() => {
    if (!editing) setSaveState('idle')
  }, [vehicle.id, month, editing])

  const handlePresetChange = (newPreset: string) => {
    setPreset(newPreset)
    const presetInfo = WORK_PRESETS.find((p) => p.id === newPreset)
    if (presetInfo?.autoFill && shiftNorm > 0 && !editing) {
      setShiftMin(String(shiftNorm))
      setAutoFillFlash(true)
      setTimeout(() => setAutoFillFlash(false), 800)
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
    setKm(String((editing.city_km ?? 0) + (editing.highway_km ?? 0)))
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
    return () => { cancelled = true }
  }, [vehicle.id, date, editing])

  useEffect(() => {
    if (!date) { setPreview(null); return }
    const timer = setTimeout(async () => {
      const { data, error } = await supabase.rpc('calculate_fuel_used', {
        p_vehicle_id: vehicle.id,
        p_trip_date: date,
        p_city_km: num(km),
        p_highway_km: 0,
        p_pump_min: num(pumpMin),
        p_no_pump_min: num(noPumpMin),
        p_shift_min: num(shiftMin),
        p_season: seasonOverride,
      })
      if (error) { console.warn('calculate_fuel_used:', error); setPreview(null); return }
      const calc = (Array.isArray(data) ? data[0] : data) as { fuel_used: number; order_id: string | null; season: Season | null } | null
      setPreview({ fuelUsed: Number(calc?.fuel_used ?? 0), orderId: calc?.order_id ?? null, season: calc?.season ?? null })
    }, 300)
    return () => clearTimeout(timer)
  }, [vehicle.id, date, km, pumpMin, noPumpMin, shiftMin, seasonOverride])

  useEffect(() => {
    const id = preview?.orderId
    if (!id) { setOrderNumber(null); return }
    let cancelled = false
    supabase.from('fuel_orders').select('order_number').eq('id', id).single().then(({ data }) => {
      if (!cancelled) setOrderNumber((data as { order_number: string } | null)?.order_number ?? null)
    })
    return () => { cancelled = true }
  }, [preview?.orderId])

  const usedVal = preview?.fuelUsed ?? 0
  const startVal = num(startFuel)
  const calcLeft = Math.round((startVal + num(filled) - usedVal) * 100) / 100
  const odoStartNum = parseFloat(odoStart)
  const odoEndNum = parseFloat(odometer)
  const odoError = !Number.isNaN(odoStartNum) && !Number.isNaN(odoEndNum) && odoEndNum < odoStartNum

  const warnings = useMemo(() => {
    const w: string[] = []
    if (odoError) w.push('Спидометр «конец» меньше «начала»')
    if (num(km) > 500) w.push(`Большой пробег за выезд (${num(km)} км)`)
    const mins = num(pumpMin) + num(noPumpMin) + num(shiftMin)
    if (mins > 600) w.push(`Слишком много минут (${mins})`)
    if (calcLeft < 0) w.push(`Остаток уйдёт в минус (${calcLeft.toFixed(2)} л)`)
    if (preview && !preview.orderId && (num(km) > 0 || mins > 0)) w.push('Нет приказа/нормы — расход может быть 0')
    if (manualLeftOn) w.push('Ручной замер: следующие выезды пойдут от него')
    return w
  }, [odoError, km, pumpMin, noPumpMin, shiftMin, calcLeft, preview, manualLeftOn])

  const workDescription = place ? `${PRESET_LABELS[preset] ?? preset}: ${place}` : PRESET_LABELS[preset] ?? preset

  const buildPayload = (): TripPayload => ({
    trip_date: date,
    work_description: workDescription.trim(),
    city_km: num(km),
    highway_km: 0,
    pump_min: num(pumpMin),
    no_pump_min: num(noPumpMin),
    shift_duty_min: num(shiftMin),
    odometer: num(odometer),
    odometer_start: num(odoStart),
    fuel_start: num(startFuel),
    fuel_start_manual: startFuelEdited,
    fuel_filled: num(filled),
    season_override: seasonOverride,
    ...(manualLeftOn ? { fuel_left_manual: true, fuel_left: parseFloat(manualLeft) } : {}),
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canEdit || !date || !workDescription.trim()) return
    if (odometer === '' || odoStart === '' || odoError) return
    if (startFuel === '') return
    if (manualLeftOn && (isNaN(parseFloat(manualLeft)) || parseFloat(manualLeft) < 0)) return

    setSaveState('saving')
    try {
      await onSubmit(buildPayload())
      setSaveState('success')
      setTimeout(() => {
        setSaveState('idle')
        setPlace('')
        setKm('')
        setPumpMin('')
        setNoPumpMin('')
        setShiftMin(preset === 'shift' ? String(shiftNorm) : '')
        setFilled('')
        setManualLeftOn(false)
        setManualLeft('')
      }, 500)
    } catch {
      setSaveState('idle')
    }
  }

  const inputCls = 'input !min-h-[40px] !py-2 !text-sm !font-medium'
  const seasonWord = preview?.season === 'winter' ? 'зима' : 'лето'
  const orderHasSeason = !!orderNumber && /зим|лет/i.test(orderNumber)
  const showSeason = !orderHasSeason

  return (
    <form onSubmit={handleSubmit} className="sticky top-0 z-10 bg-white/95 dark:bg-[#1e1a18]/95 backdrop-blur border-b-2 border-primary-200 dark:border-primary-800 shadow-lg">
      {/* STICKY BAR */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-gradient-to-r from-primary-50 to-white dark:from-[#351615] dark:to-[#1e1a18] border-b border-primary-100 dark:border-primary-900">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-lg">🚒</span>
          <span className="font-bold text-gray-900 dark:text-[#faf6f4]">{vehicle.plate}</span>
          <span className="text-gray-500 dark:text-[#9b8c86]">·</span>
          <span className="text-gray-600 dark:text-[#c9bbb5]">{date}</span>
        </div>
        {onChangeMonth && (
          <div className="flex items-center gap-2">
            <button type="button" className="btn-secondary !min-h-[32px] !py-1 !px-2" onClick={() => onChangeMonth(shiftMonth(month, -1))} title="Предыдущий месяц">
              <ChevronLeft size={14} />
            </button>
            <button type="button" className="btn-secondary !min-h-[32px] !py-1 !px-3 text-xs font-semibold" onClick={() => onChangeMonth(month)}>
              <Calendar size={12} className="mr-1" />
              {monthLabel(month)}
            </button>
            <button type="button" className="btn-secondary !min-h-[32px] !py-1 !px-2" onClick={() => onChangeMonth(shiftMonth(month, 1))} title="Следующий месяц">
              <ChevronRight size={14} />
            </button>
          </div>
        )}
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {/* Заголовок */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`w-11 h-11 rounded-xl grid place-items-center shadow-sm ${editing ? 'bg-amber-100 dark:bg-amber-900/30' : 'bg-primary-100 dark:bg-primary-900/30'}`}>
              {editing ? <span className="text-xl">✏️</span> : <span className="text-xl">➕</span>}
            </div>
            <div>
              <h3 className="font-bold text-gray-900 dark:text-[#faf6f4] text-base">
                {editing ? 'Правка выезда' : 'Новый выезд'}
              </h3>
              <p className="text-xs text-gray-500 dark:text-[#b3a49e]">
                {editing ? 'Измените данные и сохраните' : 'Заполните поля и сохраните в карточку'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onOpenBatchShift && !editing && (
              <button type="button" onClick={onOpenBatchShift} className="inline-flex items-center gap-1.5 min-h-[38px] rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition">
                <Zap size={14} />
                Смены на месяц
              </button>
            )}
            {editing && (
              <button type="button" className="btn-secondary !min-h-[38px] !py-1.5 !text-sm" onClick={onCancelEdit}>
                <X size={14} /> Отмена
              </button>
            )}
          </div>
        </div>

        {/* СТРОКА 1: Дата + Характер выезда */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-3">
            <Field icon={Calendar} label="Дата" required>
              <input type="date" className={inputCls} value={date} onChange={(e) => { setDate(e.target.value); odoEndEditedRef.current = false }} required />
            </Field>
          </div>
          <div className="sm:col-span-9">
            <Field label="Характер выезда" required>
              <div className="flex flex-wrap gap-1.5">
                {WORK_PRESETS.map((p) => (
                  <button key={p.id} type="button" onClick={() => handlePresetChange(p.id)} className={`min-h-[40px] rounded-lg px-3 py-2 text-sm font-medium transition-all ${preset === p.id ? 'bg-primary-700 text-white shadow-sm' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'}`}>
                    <span className="mr-1">{p.icon}</span>
                    {p.label}
                    {p.autoFill && shiftNorm > 0 && !editing && <span className="ml-1 text-[10px] opacity-75">({shiftNorm} мин)</span>}
                  </button>
                ))}
              </div>
            </Field>
          </div>
        </div>

        {/* СТРОКА 2: Место работы — НА ВСЮ ШИРИНУ */}
        <div className="w-full">
          <Field icon={MapPin} label="Место работы / адрес">
            <input type="text" className={inputCls} placeholder="Место работы / адрес (необязательно)" value={place} onChange={(e) => setPlace(e.target.value)} />
          </Field>
        </div>

        {/* СТРОКА 3: Все поля ввода в одну строку */}
        <div className="grid grid-cols-2 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-2">
            <Field icon={Route} label="Пройдено, км">
              <input type="number" inputMode="decimal" min="0" step="0.001" className={inputCls} placeholder="0" value={km} onChange={(e) => setKm(e.target.value)} />
            </Field>
          </div>
          <div className="sm:col-span-1">
            <Field icon={Timer} label="Насос, мин">
              <input type="number" inputMode="decimal" min="0" step="0.001" className={inputCls} placeholder="0" value={pumpMin} onChange={(e) => setPumpMin(e.target.value)} />
            </Field>
          </div>
          <div className="sm:col-span-1">
            <Field icon={Timer} label="Без нас., мин">
              <input type="number" inputMode="decimal" min="0" step="0.001" className={inputCls} placeholder="0" value={noPumpMin} onChange={(e) => setNoPumpMin(e.target.value)} />
            </Field>
          </div>
          <div className="sm:col-span-1">
            <Field icon={Timer} label="Смена, мин">
              <input type="number" inputMode="decimal" min="0" step="0.001" className={`${inputCls} transition-all duration-500 ${autoFillFlash ? 'ring-2 ring-emerald-400 bg-emerald-50 dark:bg-emerald-900/20' : ''}`} placeholder="0" value={shiftMin} onChange={(e) => setShiftMin(e.target.value)} />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field icon={Gauge} label="Спидометр нач." required>
              <input type="number" inputMode="decimal" min="0" step="0.001" className={`${inputCls} ${odoError ? '!border-red-500' : ''}`} placeholder="начало" value={odoStart} onChange={(e) => setOdoStart(e.target.value)} />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field icon={Gauge} label="Спидометр кон." required>
              <input type="number" inputMode="decimal" min="0" step="0.001" className={`${inputCls} ${odoError ? '!border-red-500' : ''}`} placeholder="конец" value={odometer} onChange={(e) => { setOdometer(e.target.value); odoEndEditedRef.current = true }} required />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field icon={Fuel} label="Заправлено, л">
              <input type="number" inputMode="decimal" min="0" step="0.001" className={inputCls} placeholder="0" value={filled} onChange={(e) => setFilled(e.target.value)} />
            </Field>
          </div>
          <div className="sm:col-span-1" />
        </div>

        {/* СТРОКА 4: Кнопка Сохранить — НА ВСЮ ШИРИНУ */}
        <button
          type="submit"
          className={`w-full !min-h-[48px] text-base font-bold relative overflow-hidden rounded-xl transition-all flex items-center justify-center gap-2 ${
            saveState === 'success'
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg shadow-emerald-500/30'
              : 'bg-primary-700 hover:bg-primary-800 text-white shadow-lg shadow-primary-500/30'
          } disabled:opacity-50 disabled:cursor-not-allowed`}
          disabled={busy || !canEdit || odoError || saveState !== 'idle'}
        >
          {saveState === 'saving' && (
            <span className="absolute inset-0 flex items-center justify-center bg-primary-700">
              <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            </span>
          )}
          {saveState === 'success' ? (
            <span className="relative z-10 flex items-center gap-2">
              <span className="text-xl">✓</span> Сохранено
            </span>
          ) : (
            <span className={`relative z-10 flex items-center gap-2 ${saveState === 'saving' ? 'opacity-0' : ''}`}>
              <span className="text-xl">✓</span>
              {editing ? 'Сохранить правку' : 'Сохранить выезд'}
            </span>
          )}
        </button>

        {/* СТРОКА 5: Предпросмотр расхода + Кнопка точности */}
        <div className={`rounded-lg border px-4 py-3 transition-colors ${calcLeft < 0 ? 'bg-red-50 border-red-200 dark:bg-red-900/20 dark:border-red-800' : 'bg-gradient-to-r from-emerald-50 to-green-50 border-emerald-200 dark:from-emerald-900/20 dark:to-green-900/20 dark:border-emerald-800'}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <div className="flex items-center gap-2">
                <Fuel size={16} className={calcLeft < 0 ? 'text-red-600' : 'text-emerald-600'} />
                <span className="text-gray-600 dark:text-[#c9bbb5]">Расход:</span>
                <span className={`font-bold text-base ${calcLeft < 0 ? 'text-red-700' : 'text-emerald-700 dark:text-emerald-400'}`}>{fmt(usedVal)} л</span>
              </div>
              <div className="text-gray-400">→</div>
              <div className="flex items-center gap-2">
                <span className="text-gray-600 dark:text-[#c9bbb5]">Остаток:</span>
                <span className={`font-bold text-base ${calcLeft < 0 ? 'text-red-700' : 'text-emerald-700 dark:text-emerald-400'}`}>
                  {fmt(manualLeftOn && manualLeft !== '' ? parseFloat(manualLeft) : calcLeft)} л
                </span>
              </div>
              {preview?.orderId && orderNumber && (
                <span className="text-xs text-gray-500 dark:text-[#9b8c86]">
                  📄 приказ {orderNumber}{showSeason ? `, ${seasonWord}` : ''}
                </span>
              )}
              {odoError && (
                <span className="flex items-center gap-1 text-sm font-semibold text-red-600">
                  <AlertCircle size={14} /> Спидометр «конец» меньше «начала»
                </span>
              )}
            </div>
            {/* Кнопка точности — справа */}
            <button
              type="button"
              onClick={toggle}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 text-white px-4 py-2 text-sm font-bold hover:bg-blue-700 active:scale-95 transition shadow-md whitespace-nowrap"
              title="Переключить точность: сотые (0.00) или тысячные (0.000)"
            >
              <Hash size={16} />
              Точность: {decimals === 2 ? '0.00' : '0.000'} л
            </button>
          </div>
        </div>

        {/* Доп. настройки */}
        <details className="text-sm">
          <summary className="cursor-pointer text-xs text-gray-500 hover:text-gray-700 dark:text-[#9b8c86] dark:hover:text-[#b3a49e] py-1">
            ⚙️ Дополнительно (сезон, ручной замер)
          </summary>
          <div className="mt-2 space-y-3 pt-3 border-t border-gray-200 dark:border-[#332c29]">
            <div>
              <div className="text-xs font-semibold text-gray-600 dark:text-[#b3a49e] mb-2">Сезон</div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setSeasonOverride(null)} className={`min-h-[36px] rounded-lg px-4 py-1.5 text-xs font-medium transition ${seasonOverride === null ? 'bg-primary-700 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'}`}>🌤 Авто</button>
                <button type="button" onClick={() => setSeasonOverride('winter')} className={`min-h-[36px] rounded-lg px-4 py-1.5 text-xs font-medium transition ${seasonOverride === 'winter' ? 'bg-sky-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'}`}>❄️ Зима</button>
                <button type="button" onClick={() => setSeasonOverride('summer')} className={`min-h-[36px] rounded-lg px-4 py-1.5 text-xs font-medium transition ${seasonOverride === 'summer' ? 'bg-amber-500 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'}`}>☀️ Лето</button>
              </div>
            </div>
            <label className="flex cursor-pointer select-none items-center gap-2.5 p-3 rounded-lg bg-gray-50 dark:bg-[#2b2521] hover:bg-gray-100 dark:hover:bg-[#332c29] transition">
              <input type="checkbox" className="w-4 h-4 accent-primary-600" checked={manualLeftOn} onChange={(e) => { setManualLeftOn(e.target.checked); if (!e.target.checked) setManualLeft('') }} />
              <div>
                <div className="text-xs font-semibold text-gray-700 dark:text-[#ded2cc]">Ручной замер остатка</div>
                <div className="text-[11px] text-gray-500 dark:text-[#9b8c86]">По фактическому уровню в баке</div>
              </div>
            </label>
            {manualLeftOn && (
              <div className="flex items-center gap-2 pl-3">
                <label className="text-xs font-semibold text-gray-600 dark:text-[#b3a49e]">Факт. остаток, л:</label>
                <input type="number" inputMode="decimal" min="0" step="0.001" className="input !min-h-[36px] !py-1.5 w-32" value={manualLeft} onChange={(e) => setManualLeft(e.target.value)} placeholder={fmt(calcLeft)} required />
              </div>
            )}
          </div>
        </details>

        {warnings.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300 space-y-1">
            {warnings.map((w, i) => (
              <div key={i} className="flex items-start gap-2">
                <AlertCircle size={14} className="shrink-0 mt-0.5" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </form>
  )
}
