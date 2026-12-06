import { useState, useEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import type { Vehicle, FuelCalcPreview, Season } from '@/types/database'
import toast from 'react-hot-toast'
import { format } from 'date-fns'
import { Calculator, Save, AlertCircle, Info, Clock, Fuel, ExternalLink } from 'lucide-react'

const WORK_PRESETS = ['Смена караула', 'Пожар', 'ПТУ', 'Занятия', 'ПТЗ', 'Прочее']

const monthKey = (d: string) => d.slice(0, 7)
const MONTH_NAMES = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']
const monthLabel = (m: string) => { const [y, mo] = m.split('-').map(Number); return mo >= 1 && mo <= 12 ? `${MONTH_NAMES[mo - 1]} ${y}` : m }
const fmtDate = (s: string) => { const [y, m, d] = s.slice(0, 10).split('-'); return d && m && y ? `${d}.${m}.${y}` : s }
const seasonOf = (d: string): Season => { const m = +d.slice(5, 7); return m >= 4 && m <= 10 ? 'summer' : 'winter' }
const seasonLabel = (s: Season) => (s === 'winter' ? 'зимний (ноя–мар)' : 'летний (апр–окт)')
const num = (v: string) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0 }
const fmt = (n: number | null | undefined, d = 2) =>
  n == null || Number.isNaN(n) ? '—' : n.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d })

export default function TripEntryPage() {
  const { profile, isAdmin, user, accessibleUnitIds } = useAuth()
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [loadingVehicles, setLoadingVehicles] = useState(true)
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<FuelCalcPreview | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)

  const [vehicleId, setVehicleId] = useState('')
  const [tripDate, setTripDate] = useState(format(new Date(), 'yyyy-MM-dd'))

  const [workPreset, setWorkPreset] = useState('Смена караула')
  const [workPlace, setWorkPlace] = useState('')
  const [cityKm, setCityKm] = useState('')
  const [highwayKm, setHighwayKm] = useState('')
  const [pumpMin, setPumpMin] = useState('')
  const [noPumpMin, setNoPumpMin] = useState('')
  const [shiftDutyMin, setShiftDutyMin] = useState('')
  const [odometer, setOdometer] = useState('')
  const [fuelFilled, setFuelFilled] = useState('')
  const [manualLeftOn, setManualLeftOn] = useState(false)
  const [manualLeft, setManualLeft] = useState('')
  const [odoStart, setOdoStart] = useState('')
  const [odoEndEdited, setOdoEndEdited] = useState(false)
  const [startFuel, setStartFuel] = useState('')
  const [startFuelEdited, setStartFuelEdited] = useState(false)
  const [hasTrips, setHasTrips] = useState<boolean | null>(null)
  const [lastTripDate, setLastTripDate] = useState<string | null>(null)
  const [seasonOverride, setSeasonOverride] = useState<Season | null>(null)

  const [monthBalance, setMonthBalance] = useState<{ opening_fuel: number; opening_odometer: number } | null>(null)
  const [monthBalanceLoading, setMonthBalanceLoading] = useState(false)
  const [monthBalanceReload, setMonthBalanceReload] = useState(0)
  const prevVehicleRef = useRef('')

  useEffect(() => {
    async function load() {
      setLoadingVehicles(true)
      let query = supabase.from('vehicles').select('*, unit:units(*)').eq('is_active', true).order('plate')
      if (!isAdmin && accessibleUnitIds.length > 0) query = query.in('unit_id', accessibleUnitIds)
      const { data, error } = await query
      if (error) { toast.error('Не удалось загрузить технику'); console.error(error) }
      else {
        setVehicles((data as Vehicle[]) || [])
        if (data && data.length === 1) setVehicleId(data[0].id)
      }
      setLoadingVehicles(false)
    }
    if (profile) load()
  }, [profile, isAdmin])

  const selectedVehicle = useMemo(() => vehicles.find((v) => v.id === vehicleId), [vehicles, vehicleId])
  const canEdit = !!selectedVehicle && (isAdmin || (!!selectedVehicle.unit_id && accessibleUnitIds.includes(selectedVehicle.unit_id)))
  const workDescription = workPlace ? `${workPreset}: ${workPlace}` : workPreset
  const month = monthKey(tripDate)
  const startLocked = hasTrips !== false || !!monthBalance
  const startSource = monthBalance ? 'из месячного учёта' : hasTrips ? 'из предыдущего выезда' : ''

  useEffect(() => {
    if (!vehicleId) return
    const isNewVehicle = prevVehicleRef.current !== vehicleId
    prevVehicleRef.current = vehicleId
    async function loadStart() {
      const [{ data: lastTrip }, { data: prevOdo }] = await Promise.all([
        supabase.from('trips')
          .select('trip_date')
          .eq('vehicle_id', vehicleId)
          .order('trip_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase.rpc('get_previous_odometer', { p_vehicle_id: vehicleId, p_trip_date: tripDate }),
      ])
      const start = String(prevOdo ?? selectedVehicle?.odometer_start ?? 0)
      setHasTrips(!!lastTrip)
      setLastTripDate(lastTrip?.trip_date ?? null)
      setOdoStart(start)
      if (isNewVehicle) {
        setOdometer(start)
        setOdoEndEdited(false)
      } else if (!odoEndEdited) {
        setOdometer(start)
      }
      setStartFuelEdited(false)
    }
    loadStart()
  }, [vehicleId, tripDate, selectedVehicle])

  useEffect(() => {
    if (!vehicleId || !tripDate) { setPreview(null); return }
    const timer = setTimeout(async () => {
      setPreviewLoading(true)
      try {
        const city = parseFloat(cityKm) || 0
        const highway = parseFloat(highwayKm) || 0
        const pump = parseFloat(pumpMin) || 0
        const noPump = parseFloat(noPumpMin) || 0
        const shift = parseFloat(shiftDutyMin) || 0
        const filled = parseFloat(fuelFilled) || 0
        const { data: calcData, error: calcError } = await supabase.rpc('calculate_fuel_used', {
          p_vehicle_id: vehicleId,
          p_trip_date: tripDate,
          p_city_km: city,
          p_highway_km: highway,
          p_pump_min: pump,
          p_no_pump_min: noPump,
          p_shift_min: shift,
          p_season: seasonOverride,
        })
        if (calcError) {
          console.warn('RPC calculate_fuel_used:', calcError)
          setPreview({ fuel_used: 0, order_id: null, season: null, fuel_left: 0, prev_fuel_left: 0 })
          setPreviewLoading(false)
          return
        }
        const calc = Array.isArray(calcData) ? calcData[0] : calcData
        const fuelUsed = Number(calc?.fuel_used ?? 0)
        const orderId = calc?.order_id ?? null
        const season = (calc?.season as Season) ?? null
        const { data: prevData } = await supabase.rpc('get_previous_fuel_left', { p_vehicle_id: vehicleId, p_trip_date: tripDate })
        const prevLeft = Number(prevData ?? selectedVehicle?.initial_fuel ?? 0)
        const fuelLeft = Math.round((prevLeft + filled - fuelUsed) * 1000) / 1000
        let orderNumber: string | undefined
        if (orderId) {
          const { data: order } = await supabase.from('fuel_orders').select('order_number').eq('id', orderId).single()
          orderNumber = order?.order_number
        }
        setPreview({ fuel_used: fuelUsed, order_id: orderId, order_number: orderNumber, season, fuel_left: fuelLeft, prev_fuel_left: prevLeft })
      } catch (err) { console.error(err) }
      finally { setPreviewLoading(false) }
    }, 400)
    return () => clearTimeout(timer)
  }, [vehicleId, tripDate, cityKm, highwayKm, pumpMin, noPumpMin, shiftDutyMin, fuelFilled, seasonOverride, selectedVehicle])

  useEffect(() => { if (preview && !startFuelEdited) setStartFuel(String(preview.prev_fuel_left)) }, [preview, startFuelEdited])

  useEffect(() => { if (startLocked) setStartFuelEdited(false) }, [startLocked])

  useEffect(() => {
    if (!vehicleId) { setMonthBalance(null); return }
    let cancelled = false
    async function loadBalance() {
      setMonthBalanceLoading(true)
      const { data, error } = await supabase.from('vehicle_monthly_balances')
        .select('opening_fuel, opening_odometer')
        .eq('vehicle_id', vehicleId)
        .eq('month_start', `${month}-01`)
        .maybeSingle()
      if (cancelled) return
      if (error) console.warn('vehicle_monthly_balances:', error)
      setMonthBalance(data ? { opening_fuel: Number(data.opening_fuel), opening_odometer: Number(data.opening_odometer) } : null)
      setMonthBalanceLoading(false)
    }
    loadBalance()
    return () => { cancelled = true }
  }, [vehicleId, month, monthBalanceReload])

  const startVal = parseFloat(startFuel) || 0
  const usedVal = preview?.fuel_used ?? 0
  const calcLeft = Math.round((startVal + (parseFloat(fuelFilled) || 0) - usedVal) * 1000) / 1000
  const odoStartNum = parseFloat(odoStart)
  const odoEndNum = parseFloat(odometer)
  const odoError = !isNaN(odoStartNum) && !isNaN(odoEndNum) && odoEndNum < odoStartNum
  const distanceByOdo = !isNaN(odoStartNum) && !isNaN(odoEndNum) ? odoEndNum - odoStartNum : 0
  const totalKm = (parseFloat(cityKm) || 0) + (parseFloat(highwayKm) || 0)

  const warnings = useMemo(() => {
    const w: string[] = []
    if (odoError) w.push('Спидометр «на конец» меньше, чем «на начало».')
    if (distanceByOdo > 2000) w.push(`Очень большой пробег за выезд (${distanceByOdo.toFixed(0)} км) — проверьте показания.`)
    const mins = num(pumpMin) + num(noPumpMin) + num(shiftDutyMin)
    if (mins > 600) w.push(`Слишком много минут (${mins}). Проверьте время работы.`)
    if (selectedVehicle?.tank_capacity && num(fuelFilled) > Number(selectedVehicle.tank_capacity)) w.push('Заправка больше ёмкости бака.')
    if (calcLeft < 0) w.push(`Расход больше топлива: остаток уйдёт в минус (${calcLeft.toFixed(2)} л).`)
    if (selectedVehicle?.tank_capacity && calcLeft > Number(selectedVehicle.tank_capacity) + 0.01) w.push('Остаток больше ёмкости бака — проверьте данные.')
    if (manualLeftOn) w.push('Включён ручной замер остатка: следующие выезды будут считаться от него.')
    if (seasonOverride && seasonOverride !== seasonOf(tripDate)) w.push(`Сезон выбран вручную (${seasonLabel(seasonOverride)}), а дата относится к ${seasonLabel(seasonOf(tripDate))}.`)
    if (!preview?.order_id && (num(cityKm) > 0 || num(highwayKm) > 0 || num(pumpMin) > 0 || num(noPumpMin) > 0 || num(shiftDutyMin) > 0)) w.push('Не найден приказ/норма для этой машины на дату — расход может быть 0.')
    if (totalKm > 0 && distanceByOdo > 0 && Math.abs(totalKm - distanceByOdo) > 50) w.push(`Пробег по полям (${totalKm.toFixed(1)} км) сильно отличается от разницы спидометра (${distanceByOdo.toFixed(1)} км).`)
    return w
  }, [odoError, distanceByOdo, pumpMin, noPumpMin, shiftDutyMin, selectedVehicle, fuelFilled, calcLeft, manualLeftOn, seasonOverride, tripDate, preview, cityKm, highwayKm, totalKm])

  const startHint = startFuelEdited
    ? 'Начало задано вручную для этого выезда — сохранится как ручное. Начало месяца в целом меняется в «Месячном учёте».'
    : hasTrips === true
      ? `Начало подставлено из предыдущего выезда: ${preview ? preview.prev_fuel_left.toFixed(2) : '…'} л${lastTripDate ? ' (' + fmtDate(lastTripDate) + ')' : ''}.`
      : hasTrips === false
        ? `Первый выезд: начальный остаток из карточки машины (${selectedVehicle?.initial_fuel ?? 0} л). Можно ввести вручную или задать в «Месячном учёте».`
        : 'Загружаю начальные показания…'

  const addShiftDuty = () => {
    const add = selectedVehicle?.shift_minutes ?? 0
    if (add <= 0) { toast('У машины не задан норматив смены (мин).'); return }
    setShiftDutyMin(String((parseFloat(shiftDutyMin) || 0) + add))
  }

  const clearMinutes = () => {
    setPumpMin(''); setNoPumpMin(''); setShiftDutyMin('')
  }

  const shiftNorm = selectedVehicle?.shift_minutes ?? 0

  const validate = (): string | null => {
    if (!vehicleId) return 'Выберите машину.'
    if (!tripDate) return 'Укажите дату.'
    if (!workDescription.trim()) return 'Укажите характер выезда и место работы.'
    if (odoStart === '' || odometer === '' || parseFloat(odoStart) < 0) return 'Укажите спидометр на начало и на конец.'
    if (odoError) return 'Спидометр на конец не может быть меньше, чем на начало.'
    if (startFuel === '' || parseFloat(startFuel) < 0) return 'Укажите остаток топлива на начало.'
    if (manualLeftOn) {
      const ml = parseFloat(manualLeft)
      if (isNaN(ml) || ml < 0) return 'Укажите фактический остаток (0 или больше).'
      if (selectedVehicle?.tank_capacity && ml > Number(selectedVehicle.tank_capacity)) return `Остаток больше ёмкости бака (${selectedVehicle.tank_capacity} л).`
    }
    if (distanceByOdo > 5000) return 'Пробег за выезд слишком большой (> 5000 км). Проверьте спидометр.'
    const mins = num(pumpMin) + num(noPumpMin) + num(shiftDutyMin)
    if (mins > 1440) return 'Сумма минут больше 1440. Проверьте время работы.'
    if (selectedVehicle?.tank_capacity && num(fuelFilled) > Number(selectedVehicle.tank_capacity) * 2) return 'Заправка слишком большая. Проверьте значение.'
    return null
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const err = validate()
    if (err) { toast.error(err); return }
    if (warnings.length > 0 && !window.confirm('Есть предупреждения:\n- ' + warnings.join('\n- ') + '\n\nСохранить всё равно?')) return
    setSaving(true)
    const payload = {
      vehicle_id: vehicleId,
      trip_date: tripDate,
      work_description: workDescription.trim(),
      city_km: parseFloat(cityKm) || 0,
      highway_km: parseFloat(highwayKm) || 0,
      pump_min: parseFloat(pumpMin) || 0,
      no_pump_min: parseFloat(noPumpMin) || 0,
      shift_duty_min: parseFloat(shiftDutyMin) || 0,
      odometer: parseFloat(odometer),
      odometer_start: parseFloat(odoStart),
      fuel_start: parseFloat(startFuel),
      fuel_start_manual: startFuelEdited || hasTrips === false,
      fuel_filled: parseFloat(fuelFilled) || 0,
      season_override: seasonOverride,
      created_by: user?.id,
      ...(manualLeftOn ? { fuel_left_manual: true, fuel_left: parseFloat(manualLeft) } : {}),
    }
    const { data, error } = await supabase.from('trips').insert(payload).select().single()
    setSaving(false)
    if (error) {
      const msg = error.message.includes('отрицательным') || error.message.includes('превышает ёмкость')
        ? error.message
        : error.message.includes('закрыт') ? 'Период закрыт для редактирования' : `Ошибка: ${error.message}`
      toast.error(msg)
      console.error(error)
      return
    }
    toast.success(`Выезд сохранён. Расход: ${data.fuel_used ?? '—'} л, остаток: ${data.fuel_left ?? '—'} л`)
    setWorkPlace(''); setCityKm(''); setHighwayKm('')
    setPumpMin(''); setNoPumpMin(''); setShiftDutyMin(''); setFuelFilled('')
    setManualLeftOn(false); setManualLeft(''); setSeasonOverride(null)
    if (data.odometer != null) { setOdoStart(String(data.odometer)); setOdometer(String(data.odometer)) }
    setOdoEndEdited(false)
    if (data.fuel_left != null) { setStartFuel(String(data.fuel_left)); setStartFuelEdited(false) }
    setHasTrips(true)
    setLastTripDate(tripDate)
    setMonthBalanceReload((n) => n + 1)
  }

  if (loadingVehicles) return (
    <div className="flex justify-center py-12">
      <div className="w-10 h-10 border-4 border-primary-200 border-t-primary-700 rounded-full animate-spin" />
    </div>
  )
  if (vehicles.length === 0) return (
    <div className="card text-center py-12">
      <AlertCircle className="w-12 h-12 text-gray-400 mx-auto mb-3" />
      <p className="text-gray-600 text-lg">Нет доступной техники</p>
      <p className="text-gray-500 text-sm mt-1">Обратитесь к администратору для добавления машин</p>
    </div>
  )

  return (
    <div className="space-y-4">
      <h2 className="page-title">Эксплуатационная карточка — ввод выезда</h2>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="card space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Государственный номер автомобиля *</label>
              <select className="input" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} required>
                <option value="">— выберите —</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} · {v.brand}{v.vehicle_type ? ` (${v.vehicle_type})` : ''}{v.unit ? ` · ${v.unit.name}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Дата *</label>
              <input type="date" className="input" value={tripDate} onChange={(e) => setTripDate(e.target.value)} required />
            </div>
          </div>
          {selectedVehicle && (
            <div className="flex flex-wrap gap-3 text-sm text-gray-600 bg-gray-50 rounded-lg px-3 py-2">
              <span>Вид топлива: <strong>{selectedVehicle.fuel_type}</strong></span>
              <span>Бак: <strong>{selectedVehicle.tank_capacity} л</strong></span>
              {selectedVehicle.unit && <span>Подразделение: <strong>{selectedVehicle.unit.name}</strong></span>}
            </div>
          )}
          <div>
            <label className="label">Нормы расхода (сезон)</label>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setSeasonOverride(null)}
                className={`px-4 py-2.5 rounded-lg text-sm font-medium min-h-[44px] transition-colors ${
                  seasonOverride === null ? 'bg-primary-700 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                Авто по дате
              </button>
              <button type="button" onClick={() => setSeasonOverride('winter')}
                className={`px-4 py-2.5 rounded-lg text-sm font-medium min-h-[44px] transition-colors ${
                  seasonOverride === 'winter' ? 'bg-sky-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                ❄️ Зима
              </button>
              <button type="button" onClick={() => setSeasonOverride('summer')}
                className={`px-4 py-2.5 rounded-lg text-sm font-medium min-h-[44px] transition-colors ${
                  seasonOverride === 'summer' ? 'bg-amber-500 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                ☀️ Лето
              </button>
            </div>
            <p className="text-xs text-gray-500 mt-1.5">
              {seasonOverride === null ? 'Сезон определяется по дате выезда (зима: ноя–мар)'
                : seasonOverride === 'winter' ? 'Применяются зимние нормы независимо от даты'
                : 'Применяются летние нормы независимо от даты'}
            </p>
          </div>
        </div>

        <div className="card space-y-4">
          <div>
            <label className="label">Характер выезда и место работы *</label>
            <div className="flex flex-wrap gap-2 mb-2">
              {WORK_PRESETS.map((p) => (
                <button key={p} type="button" onClick={() => setWorkPreset(p)}
                  className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors min-h-[40px] ${
                    workPreset === p ? 'bg-primary-700 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                  {p}
                </button>
              ))}
            </div>
            <input type="text" className="input" placeholder="Место работы / адрес (необязательно)"
              value={workPlace} onChange={(e) => setWorkPlace(e.target.value)} />
          </div>
        </div>

        <div className="card space-y-4">
          <h3 className="font-semibold text-gray-800 flex items-center gap-2"><Clock size={18} /> Работа пожарного автомобиля</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div><label className="label">с насосом (в мин.)</label>
              <input type="number" inputMode="decimal" min="0" step="0.001" className="input" value={pumpMin} onChange={(e) => setPumpMin(e.target.value)} placeholder="0" /></div>
            <div><label className="label">без насоса (в мин.)</label>
              <input type="number" inputMode="decimal" min="0" step="0.001" className="input" value={noPumpMin} onChange={(e) => setNoPumpMin(e.target.value)} placeholder="0" /></div>
            <div><label className="label">при смене караула (в мин.)</label>
              <input type="number" inputMode="decimal" min="0" step="0.001" className="input" value={shiftDutyMin} onChange={(e) => setShiftDutyMin(e.target.value)} placeholder="0" /></div>
            <div><label className="label">Пройдено км. (город)</label>
              <input type="number" inputMode="decimal" min="0" step="0.001" className="input" value={cityKm} onChange={(e) => setCityKm(e.target.value)} placeholder="0" /></div>
            <div><label className="label">Пройдено км. (загород)</label>
              <input type="number" inputMode="decimal" min="0" step="0.001" className="input" value={highwayKm} onChange={(e) => setHighwayKm(e.target.value)} placeholder="0" /></div>
            <div><label className="label">Пройдено км.</label>
              <input type="number" readOnly tabIndex={-1} className="input bg-stone-100 font-bold" value={totalKm || ''} placeholder="0" /></div>
          </div>
          {selectedVehicle?.shift_minutes != null && selectedVehicle.shift_minutes > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={addShiftDuty}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold bg-primary-700 text-white hover:bg-primary-800">
                <Clock size={16} /> + Смена караула ({shiftNorm} мин)
              </button>
              <button type="button" onClick={clearMinutes}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium bg-gray-100 text-gray-700 hover:bg-gray-200">
                Очистить минуты
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-gray-400">Норматив смены не задан в карточке машины.</span>
              <button type="button" onClick={clearMinutes}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium bg-gray-100 text-gray-700 hover:bg-gray-200">
                Очистить минуты
              </button>
            </div>
          )}
        </div>

        <div className="card space-y-4">
          <h3 className="font-semibold text-gray-800 flex items-center gap-2"><Fuel size={18} /> Показания спидометра и топливо</h3>
          {hasTrips === false && !monthBalance && (
            <p className="rounded-xl bg-amber-50 text-amber-800 text-sm font-semibold px-4 py-3">
              Это первый выезд машины в приложении. Введите показания спидометра и остаток топлива на 1 число отчётного месяца вручную.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Показания спидометра в начале</label>
              <input type="number" inputMode="decimal" min="0" step="0.001" readOnly={startLocked}
                className={`input ${startLocked ? 'bg-stone-100 text-gray-600' : ''}`}
                value={odoStart} onChange={(e) => setOdoStart(e.target.value)} /></div>
            <div><label className="label">Показания спидометра в конце *</label>
              <input type="number" inputMode="decimal" min="0" step="0.001" className={`input ${odoError ? 'border-primary-500' : ''}`}
                value={odometer} onChange={(e) => { setOdometer(e.target.value); setOdoEndEdited(true) }} required /></div>
          </div>
          {odoError && <p className="text-primary-700 text-sm font-semibold">Конец не может быть меньше начала.</p>}
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Остаток топлива в автомобиле на 1 число отчётного месяца, л</label>
              <input type="number" inputMode="decimal" min="0" step="0.001" readOnly={startLocked}
                className={`input ${startLocked ? 'bg-stone-100 text-gray-600' : ''}`} value={startFuel}
                onChange={(e) => { if (!startLocked) { setStartFuel(e.target.value); setStartFuelEdited(true) } }} /></div>
            <div><label className="label">Заправлено в автомобиль за отчётный месяц, л</label>
              <input type="number" inputMode="decimal" min="0" step="0.001" className="input" value={fuelFilled} onChange={(e) => setFuelFilled(e.target.value)} placeholder="0" /></div>
          </div>
          {startLocked && (
            <p className="text-xs text-gray-400">
              Начальные показания заблокированы и подставляются автоматически ({startSource}). Изменить их можно в «Месячном учёте» или исправлением предыдущего выезда в журнале.
            </p>
          )}
          <p className="text-xs text-gray-500">{startHint}</p>
          {vehicleId && !monthBalanceLoading && monthBalance && (
            <p className="text-xs text-gray-500">
              На 1 число по месячному учёту: <b className="text-gray-700">{fmt(monthBalance.opening_fuel, 3)} л</b>
              {' · '}
              <Link to={`/monthly?vehicle=${vehicleId}&month=${month}`} target="_blank" rel="noreferrer" className="text-primary-700 underline">
                изменить в «Месячном учёте»
              </Link>
            </p>
          )}
          {vehicleId && !monthBalanceLoading && !monthBalance && (
            <div className="rounded-xl bg-amber-50 text-amber-800 px-4 py-3 text-sm">
              <div className="font-semibold">За {monthLabel(month)} записи в месячном учёте ещё нет.</div>
              <div className="text-xs mt-1">
                {hasTrips === false
                  ? 'Данных по машине ещё нет — остаток можно ввести вручную.'
                  : 'Сейчас начало берётся из последнего выезда.'}{' '}
                Чтобы зафиксировать остаток и спидометр на 1 число — контрольную точку для всех выездов месяца — откройте «Месячный учёт».
              </div>
              <Link to={`/monthly?vehicle=${vehicleId}&month=${month}`} target="_blank" rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary-700 underline">
                Открыть «Месячный учёт» <ExternalLink size={14} />
              </Link>
            </div>
          )}
          <label className="flex items-center gap-3 rounded-xl bg-stone-100 px-4 py-3 cursor-pointer select-none">
            <input type="checkbox" className="w-5 h-5 accent-primary-600" checked={manualLeftOn}
              onChange={(e) => { setManualLeftOn(e.target.checked); if (!e.target.checked) setManualLeft('') }} />
            <span className="font-semibold text-sm">Скорректировать «Остаток в баке автомобиля» вручную (по замеру)</span>
          </label>
          {manualLeftOn && (
            <div>
              <label className="label">Остаток в баке автомобиля (фактически), л *</label>
              <input type="number" inputMode="decimal" min="0" step="0.001" className="input" value={manualLeft}
                onChange={(e) => setManualLeft(e.target.value)} placeholder={preview ? calcLeft.toFixed(3) : '0'} required />
              {preview && manualLeft !== '' && (
                <p className="text-sm text-gray-500 mt-1.5">
                  По расчёту: {calcLeft.toFixed(3)} л, разница: {(parseFloat(manualLeft) - calcLeft > 0 ? '+' : '') + (parseFloat(manualLeft) - calcLeft).toFixed(3)} л.
                  Следующие выезды будут считаться от введённого остатка.
                </p>
              )}
            </div>
          )}
        </div>

        {vehicleId && (
          <div className="card bg-primary-50 border-primary-200">
            <h3 className="font-semibold text-primary-900 flex items-center gap-2 mb-3">
              <Calculator size={18} /> Расчёт по нормам
              {previewLoading && <span className="text-sm font-normal text-primary-600 animate-pulse">считаем...</span>}
            </h3>
            {preview ? (
              <div className="space-y-2 text-sm sm:text-base">
                <div>
                  <span className="text-gray-600">Норма: </span>
                  {preview.order_id ? (
                    <span className="font-medium text-primary-800">
                      {preview.season === 'winter' ? 'зимняя' : 'летняя'}
                      {seasonOverride ? ' (вручную)' : ' (авто)'}
                      {preview.order_number ? `, приказ № ${preview.order_number}` : ''}
                    </span>
                  ) : (
                    <span className="text-amber-700 font-medium">нет действующего приказа</span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
                  <div className="bg-white rounded-lg p-3 border border-primary-100">
                    <div className="text-xs text-gray-500">Остаток на 1 число</div>
                    <div className="text-lg font-bold text-gray-800">{startVal.toFixed(3)} л</div>
                  </div>
                  <div className="bg-white rounded-lg p-3 border border-primary-100">
                    <div className="text-xs text-gray-500">Фактически израсходовано</div>
                    <div className="text-lg font-bold text-primary-700">{preview.fuel_used.toFixed(3)} л</div>
                  </div>
                  <div className="bg-white rounded-lg p-3 border border-primary-100">
                    <div className="text-xs text-gray-500">Заправлено в автомобиль</div>
                    <div className="text-lg font-bold text-gray-800">{(parseFloat(fuelFilled) || 0).toFixed(3)} л</div>
                  </div>
                  <div className={`rounded-lg p-3 border ${
                    calcLeft < 0 ? 'bg-red-50 border-red-200' : 'bg-white border-primary-100'}`}>
                    <div className="text-xs text-gray-500">{manualLeftOn ? 'Остаток в баке (вручную)' : 'Остаток в баке автомобиля'}</div>
                    <div className={`text-lg font-bold ${calcLeft < 0 ? 'text-red-700' : 'text-green-700'}`}>
                      {(manualLeftOn && manualLeft !== '' ? parseFloat(manualLeft) : calcLeft).toFixed(3)} л
                    </div>
                  </div>
                </div>
                {calcLeft < 0 && (
                  <p className="text-red-600 text-sm mt-2 flex items-center gap-1">
                    <AlertCircle size={16} /> Остаток отрицательный — проверьте данные или заправку
                  </p>
                )}
              </div>
            ) : (
              <p className="text-gray-500 text-sm">Заполните данные для расчёта расхода</p>
            )}
            {warnings.length > 0 && (
              <div className="bg-amber-50 text-amber-800 rounded-xl px-4 py-3 text-sm space-y-1 mt-3">
                <div className="font-semibold">Проверьте перед сохранением</div>
                {warnings.map((w, i) => <div key={i}>• {w}</div>)}
              </div>
            )}
          </div>
        )}

        {!canEdit && selectedVehicle && <div className="bg-gray-50 text-gray-600 rounded-xl px-4 py-3 text-sm">Нет прав на запись по этому подразделению (режим просмотра).</div>}

        <button type="submit" className="btn-primary w-full sm:w-auto sm:min-w-[200px]" disabled={saving || !vehicleId || !canEdit}>
          <Save size={20} /> {saving ? 'Сохранение...' : 'Сохранить в карточку'}
        </button>
      </form>

      <div className="text-xs text-gray-400 flex gap-2 items-start">
        <Info size={14} className="mt-0.5 shrink-0" />
        <span>«Сохранить в карточку» записывает выезд и пересчитывает остатки по цепочке. Начало месяца (остаток и спидометр на 1 число) задаётся в «Месячном учёте» — это контрольная точка для расчёта выездов.</span>
      </div>
    </div>
  )
}
