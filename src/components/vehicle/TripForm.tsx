import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Fuel, X, Zap, Calendar, ChevronLeft, ChevronRight, Hash } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Season, Vehicle, VehicleCard, VehicleCardTrip } from '@/types/database'
import { fetchPreviousState, monthLabel, shiftMonth } from '@/lib/vehicleCard'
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
  onSubmit: (payload: TripPayload, saveAndNew?: boolean) => Promise<void>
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

function nextDate(current: string, month: string): string {
  const d = new Date(current)
  d.setDate(d.getDate() + 1)
  const next = d.toISOString().slice(0, 10)
  return next.startsWith(month) ? next : current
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
  // ФИКС 1: автозаполнение смены при ПЕРВОМ рендере (было '' → расход 0)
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
      await onSubmit(buildPayload(), false)
      setSaveState('success')
      setTimeout(() => setSaveState('idle'), 1200)
    } catch { setSaveState('idle') }
  }

  const handleSaveAndNew = async () => {
    if (!canEdit || !date || !workDescription.trim()) return
    if (odometer === '' || odoStart === '' || odoError) return
    if (startFuel === '') return

    setSaveState('saving')
    try {
      await onSubmit(buildPayload(), true)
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
        setDate(nextDate(date, month))
        odoEndEditedRef.current = false
      }, 400)
    } catch { setSaveState('idle') }
  }

  const inputCls = 'input !min-h-[40px] !py-1.5 !text-sm'
  const labelCls = 'label !mb-1 !text-xs'

  // ФИКС 2: не дублируем сезон, если он уже в номере приказа
  const seasonWord = preview?.season === 'winter' ? 'зима' : 'лето'
  const orderHasSeason = !!orderNumber && /зим|лет/i.test(orderNumber)
  const showSeason = !orderHasSeason

  return (
    <form onSubmit={handleSubmit} className="sticky top-0 z-10 bg-white/95 dark:bg-[#1e1a18]/95 backdrop-blur border-b-2 border-primary-200 dark:border-primary-800 shadow-lg">
      {/* STICKY BAR: контекст + месяц (кнопка точности убрана отсюда) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-gradient-to-r from-primary-50 to-white dark:from-[#351615] dark:to-[#1e1a18] border-b border-primary-100 dark:border-primary-900">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-lg">🚗</span>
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

      <div className="p-3 sm:p-4 space-y-3">
        {/* Акцентный заголовок */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl grid place-items-center ${editing ? 'bg-amber-100 dark:bg-amber-900/30' : 'bg-primary-100 dark:bg-primary-900/30'}`}>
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
              <button
                type="button"
                onClick={onOpenBatchShift}
                className="inline-flex items-center gap-1.5 min-h-[36px] rounded-lg bg-amber-100 dark:bg-amber-900/30 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-900/50 transition"
                title="Создать несколько смен караула сразу"
              >
                <Zap size={14} />
                Смены на месяц
              </button>
            )}
            {editing && (
              <button type="button" className="btn-secondary !min-h-[36px] !py-1 !text-sm" onClick={onCancelEdit}>
                <X size={14} /> Отмена
              </button>
            )}
          </div>
        </div>

        {/* Дата + Характер + Место */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <div className="sm:col-span-2">
            <label className={labelCls}>Дата *</label>
            <input type="date" className={inputCls} value={date} onChange={(e) => { setDate(e.target.value); odoEndEditedRef.current = false }} required />
          </div>
          <div className="sm:col-span-10">
            <label className={labelCls}>Характер выезда *</label>
            <div className="flex flex-wrap gap-1.5">
              {WORK_PRESETS.map((p) => (
                <button key={p.id} type="button" onClick={() => handlePresetChange(p.id)} className={`min-h-[36px] rounded-lg px-3 py-1.5 text-sm font-medium transition ${preset === p.id ? 'bg-primary-700 text-white shadow-sm' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'}`}>
                  {p.autoFill && shiftNorm > 0 && !editing && <span className="mr-1 text-[10px] opacity-75">({shiftNorm} мин)</span>}
                  {p.label}
                </button>
              ))}
            </div>
            <input type="text" className="input mt-1.5 !min-h-[36px]" placeholder="Место работы / адрес (необязательно)" value={place} onChange={(e) => setPlace(e.target.value)} />
          </div>
        </div>

        {/* Км + Минуты + Спидометр + Заправка + Кнопки */}
        <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
          <div className="sm:col-span-2">
            <label className={labelCls}>Пройдено, км</label>
            <input type="number" inputMode="decimal" min="0" step="0.001" className={inputCls} placeholder="0" value={km} onChange={(e) => setKm(e.target.value)} />
          </div>
          <div className="sm:col-span-1">
            <label className={labelCls}>Насос, мин</label>
            <input type="number" inputMode="decimal" min="0" step="0.001" className={inputCls} placeholder="0" value={pumpMin} onChange={(e) => setPumpMin(e.target.value)} />
          </div>
          <div className="sm:col-span-1">
            <label className={labelCls}>Без нас., мин</label>
            <input type="number" inputMode="decimal" min="0" step="0.001" className={inputCls} placeholder="0" value={noPumpMin} onChange={(e) => setNoPumpMin(e.target.value)} />
          </div>
          <div className="sm:col-span-1">
            <label className={labelCls}>Смена, мин</label>
            <input type="number" inputMode="decimal" min="0" step="0.001" className={inputCls} placeholder="0" value={shiftMin} onChange={(e) => setShiftMin(e.target.value)} />
          </div>
          <div className="sm:col-span-3">
            <label className={labelCls}>Спидометр *</label>
            <div className="flex gap-1">
              <div className="relative flex-1">
                <input type="number" inputMode="decimal" min="0" step="0.001" className={`${inputCls} w-full ${odoError ? 'border-primary-500' : ''}`} value={odoStart} onChange={(e) => setOdoStart(e.target.value)} placeholder="начало" />
                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-gray-400 pointer-events-none">нач.</span>
              </div>
              <div className="relative flex-1">
                <input type="number" inputMode="decimal" min="0" step="0.001" className={`${inputCls} w-full ${odoError ? 'border-primary-500' : ''}`} value={odometer} onChange={(e) => { setOdometer(e.target.value); odoEndEditedRef.current = true }} placeholder="конец" required />
                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-gray-400 pointer-events-none">кон.</span>
              </div>
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Заправлено, л</label>
            <input type="number" inputMode="decimal" min="0" step="0.001" className={inputCls} placeholder="0" value={filled} onChange={(e) => setFilled(e.target.value)} />
          </div>
          <div className="sm:col-span-2 flex flex-col gap-1">
            <button type="submit" className="btn-primary w-full !min-h-[40px] !text-sm font-bold relative overflow-hidden" disabled={busy || !canEdit || odoError || saveState !== 'idle'}>
              {saveState === 'saving' && <span className="absolute inset-0 flex items-center justify-center bg-primary-700"><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /></span>}
              {saveState === 'success' && <span className="absolute inset-0 flex items-center justify-center bg-emerald-600"><span className="text-white text-lg">✓</span></span>}
              <span className={saveState !== 'idle' ? 'opacity-0' : ''}>{editing ? 'Сохранить правку' : 'Сохранить'}</span>
            </button>
            {!editing && (
              <button type="button" onClick={handleSaveAndNew} className="btn-secondary w-full !min-h-[32px] !text-xs" disabled={busy || !canEdit || odoError || saveState !== 'idle'} title="Сохранить и сразу открыть форму для следующего выезда">
                Сохранить и ещё +
              </button>
            )}
          </div>
        </div>

        {/* Предпросмотр + ПЕРЕМЕЩЁННАЯ кнопка точности */}
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <div className="flex items-center gap-1.5 text-gray-600 dark:text-[#c9bbb5]">
            <Fuel size={14} />
            <span>Расход:</span>
            <span className="font-bold text-primary-700 dark:text-[#ffa294]">{fmt(usedVal)} л</span>
          </div>
          <div className="flex items-center gap-1.5 text-gray-600 dark:text-[#c9bbb5]">
            <span>→ Остаток:</span>
            <span className={`font-bold ${calcLeft < 0 ? 'text-red-600' : 'text-emerald-700 dark:text-[#86efac]'}`}>
              {fmt(manualLeftOn && manualLeft !== '' ? parseFloat(manualLeft) : calcLeft)} л
            </span>
          </div>
          {preview?.orderId && orderNumber && (
            <span className="text-xs text-gray-500 dark:text-[#9b8c86]">
              (приказ {orderNumber}{showSeason ? `, ${seasonWord}` : ''})
            </span>
          )}
          {odoError && <span className="flex items-center gap-1 text-sm font-semibold text-red-600"><AlertCircle size={14} /> Спидометр «конец» меньше «начала»</span>}

          {/* Кнопка точности — теперь здесь, залитая и подписанная */}
          <button
            type="button"
            onClick={toggle}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-blue-600 text-white px-3 py-1.5 text-xs font-bold hover:bg-blue-700 active:scale-95 transition shadow-sm"
            title="Переключить точность отображения литров: сотые (0.00) или тысячные (0.000)"
          >
            <Hash size={14} />
            Точность: {decimals === 2 ? '0.00' : '0.000'} л
          </button>
        </div>

        {/* Доп. настройки — свёрнуты по умолчанию */}
        <details className="text-sm">
          <summary className="cursor-pointer text-xs text-gray-500 hover:text-gray-700 dark:text-[#9b8c86] dark:hover:text-[#b3a49e]">
            ⚙️ Дополнительно (сезон, ручной замер)
          </summary>
          <div className="mt-2 space-y-2 pt-2 border-t border-gray-200 dark:border-[#332c29]">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setSeasonOverride(null)} className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-medium ${seasonOverride === null ? 'bg-primary-700 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'}`}>Сезон: авто</button>
              <button type="button" onClick={() => setSeasonOverride('winter')} className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-medium ${seasonOverride === 'winter' ? 'bg-sky-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'}`}>Зима</button>
              <button type="button" onClick={() => setSeasonOverride('summer')} className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-medium ${seasonOverride === 'summer' ? 'bg-amber-500 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-[#2b2521] dark:text-[#ded2cc]'}`}>Лето</button>
            </div>
            <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-gray-600 dark:text-[#c9bbb5]">
              <input type="checkbox" className="w-4 h-4 accent-primary-600" checked={manualLeftOn} onChange={(e) => { setManualLeftOn(e.target.checked); if (!e.target.checked) setManualLeft('') }} />
              Ручной замер остатка (по факту в баке)
            </label>
            {manualLeftOn && (
              <div className="flex items-center gap-2">
                <label className="text-xs">Факт. остаток, л:</label>
                <input type="number" inputMode="decimal" min="0" step="0.001" className="input !min-h-[32px] !py-1 w-32" value={manualLeft} onChange={(e) => setManualLeft(e.target.value)} placeholder={fmt(calcLeft)} required />
              </div>
            )}
          </div>
        </details>

        {warnings.length > 0 && (
          <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-[#3a2a12] dark:text-[#ffdb92]">
            {warnings.map((w, i) => <div key={i}>⚠️ {w}</div>)}
          </div>
        )}
      </div>
    </form>
  )
}
