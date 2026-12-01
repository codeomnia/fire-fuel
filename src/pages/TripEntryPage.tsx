import { useState, useEffect, useMemo, FormEvent } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import type { Vehicle, FuelCalcPreview, Season } from '@/types/database'
import toast from 'react-hot-toast'
import { format } from 'date-fns'
import { Calculator, Fuel, Gauge, Save, AlertCircle, Clock } from 'lucide-react'

const WORK_PRESETS = [
  'Смена караула', 'Пожар', 'ПТУ', 'Занятия', 'ПТЗ', 'Техническое обслуживание', 'Прочее',
]

export default function TripEntryPage() {
  const { profile, isAdmin, user } = useAuth()
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [loadingVehicles, setLoadingVehicles] = useState(true)
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<FuelCalcPreview | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)

  // Данные формы
  const [vehicleId, setVehicleId] = useState('')
  const [tripDate, setTripDate] = useState(format(new Date(), 'yyyy-MM-dd'))
  
  // Характер выезда
  const [workPreset, setWorkPreset] = useState('Смена караула')
  const [workPlace, setWorkPlace] = useState('')
  
  // Спидометр и пробег
  const [odoStart, setOdoStart] = useState('')
  const [odometer, setOdometer] = useState('')
  const [cityKm, setCityKm] = useState('')
  const [highwayKm, setHighwayKm] = useState('')
  
  // Работа автомобиля
  const [pumpMin, setPumpMin] = useState('')
  const [noPumpMin, setNoPumpMin] = useState('')
  const [shiftDutyMin, setShiftDutyMin] = useState('')
  
  // Топливо
  const [startFuel, setStartFuel] = useState('')
  const [fuelFilled, setFuelFilled] = useState('')
  const [manualLeftOn, setManualLeftOn] = useState(false)
  const [manualLeft, setManualLeft] = useState('')
  
  // Служебные состояния
  const [startFuelEdited, setStartFuelEdited] = useState(false)
  const [hasTrips, setHasTrips] = useState<boolean | null>(null)
  const [seasonOverride, setSeasonOverride] = useState<Season | null>(null)

  useEffect(() => {
    async function load() {
      setLoadingVehicles(true)
      let query = supabase.from('vehicles').select('*, unit:units(*)').eq('is_active', true).order('plate')
      if (!isAdmin && profile?.unit_id) query = query.eq('unit_id', profile.unit_id)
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

  // Предварительный расчёт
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

        // Получаем остаток с прошлого выезда (или 1-го числа)
        const { data: prevData } = await supabase.rpc('get_previous_fuel_left', {
          p_vehicle_id: vehicleId, p_trip_date: tripDate,
        })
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

  // Подтягиваем спидометр и остаток с прошлого выезда (перенос на следующий месяц)
  useEffect(() => {
    if (!vehicleId) return
    async function loadStart() {
      const { data } = await supabase.from('trips').select('odometer').eq('vehicle_id', vehicleId)
        .order('trip_date', { ascending: false }).order('created_at', { ascending: false }).limit(1).maybeSingle()
      const start = String(data?.odometer ?? selectedVehicle?.odometer_start ?? 0)
      setHasTrips(!!data)
      setOdoStart(start)
      setOdometer(start)
      setStartFuelEdited(false)
    }
    loadStart()
  }, [vehicleId, selectedVehicle])

  // Автоматический перенос остатка топлива
  useEffect(() => {
    if (preview && !startFuelEdited) setStartFuel(String(preview.prev_fuel_left))
  }, [preview, startFuelEdited])

  // Автоматический подсчет пройденных км по спидометру
  useEffect(() => {
    const a = parseFloat(odoStart)
    const b = parseFloat(odometer)
    if (!isNaN(a) && !isNaN(b) && b >= a) {
      const diff = b - a
      // По умолчанию пишем весь пробег в город, если загород не заполнен
      setCityKm(String(Math.round(diff * 10) / 10))
    }
  }, [odoStart, odometer])

  const startVal = parseFloat(startFuel) || 0
  const usedVal = preview?.fuel_used ?? 0
  const calcLeft = Math.round((startVal + (parseFloat(fuelFilled) || 0) - usedVal) * 1000) / 1000
  const odoError = !isNaN(parseFloat(odoStart)) && !isNaN(parseFloat(odometer)) && parseFloat(odometer) < parseFloat(odoStart)
  
  const totalKm = (parseFloat(cityKm) || 0) + (parseFloat(highwayKm) || 0)
  const workDescription = workPlace ? `${workPreset}: ${workPlace}` : workPreset

  const addShiftDuty = () => {
    const add = selectedVehicle?.shift_minutes ?? 0
    if (add <= 0) return
    setShiftDutyMin(String((parseFloat(shiftDutyMin) || 0) + add))
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!vehicleId) { toast.error('Выберите машину'); return }
    if (!tripDate) { toast.error('Укажите дату'); return }
    if (!workDescription.trim()) { toast.error('Укажите характер выезда'); return }
    if (odoStart === '' || odometer === '' || parseFloat(odoStart) < 0) { toast.error('Укажите показания спидометра'); return }
    if (odoError) { toast.error('Спидометр в конце не может быть меньше, чем в начале'); return }
    if (startFuel === '' || parseFloat(startFuel) < 0) { toast.error('Укажите остаток топлива на 1 число'); return }

    if (manualLeftOn) {
      const ml = parseFloat(manualLeft)
      if (isNaN(ml) || ml < 0) { toast.error('Укажите остаток в баке (0 или больше)'); return }
      if (selectedVehicle?.tank_capacity && ml > Number(selectedVehicle.tank_capacity)) { toast.error(`Остаток больше ёмкости бака (${selectedVehicle.tank_capacity} л)`); return }
    }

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
        ? error.message : error.message.includes('закрыт') ? 'Период закрыт для редактирования' : `Ошибка: ${error.message}`
      toast.error(msg); console.error(error); return
    }
    
    toast.success(`Выезд сохранён. Расход: ${data.fuel_used ?? '—'} л, остаток: ${data.fuel_left ?? '—'} л`)
    setWorkPlace(''); setCityKm(''); setHighwayKm('')
    setPumpMin(''); setNoPumpMin(''); setShiftDutyMin(''); setFuelFilled('')
    if (data.odometer) {
      setOdoStart(String(data.odometer))
      setOdometer(String(data.odometer))
    }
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
    </div>
  )

  return (
    <div className="space-y-4">
      <h2 className="page-title">Эксплуатационная карточка (Ввод выезда)</h2>
      <form onSubmit={handleSubmit} className="space-y-4">
        
        {/* Блок 1: Автомобиль и дата */}
        <div className="card space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Машина *</label>
              <select className="input" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} required>
                <option value="">— выберите —</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} · {v.brand} {v.unit ? `· ${v.unit.name}` : ''}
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
              <span>Тип: <strong>{selectedVehicle.vehicle_type || selectedVehicle.brand}</strong></span>
              <span>Бак: <strong>{selectedVehicle.tank_capacity} л</strong></span>
              <span>Топливо: <strong>{selectedVehicle.fuel_type}</strong></span>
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
          </div>
        </div>

        {/* Блок 2: Спидометр и остатки на начало */}
        <div className="card space-y-4">
          <h3 className="font-semibold text-gray-800 flex items-center gap-2"><Fuel size={18} /> Перенос с прошлого выезда (1-е число)</h3>
          {hasTrips === false && (
            <p className="rounded-xl bg-amber-50 text-amber-800 text-sm font-semibold px-4 py-3">
              Это первый выезд машины в приложении. Введите показания спидометра и остаток топлива вручную.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Показания спидометра (в начале)</label>
              <input type="number" inputMode="decimal" min="0" step="0.1" className="input" value={odoStart} onChange={(e) => setOdoStart(e.target.value)} />
            </div>
            <div>
              <label className="label">Остаток топлива на 1 число</label>
              <input type="number" inputMode="decimal" min="0" step="0.1" className="input" value={startFuel}
                onChange={(e) => { setStartFuel(e.target.value); setStartFuelEdited(true) }} />
            </div>
          </div>
          <p className="text-xs text-gray-500">Эти значения подтягиваются из последнего выезда. Меняйте их, только если они неверные.</p>
        </div>

        {/* Блок 3: Характер выезда и пробег */}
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
            <input type="text" className="input" placeholder="Место работы / адрес"
              value={workPlace} onChange={(e) => setWorkPlace(e.target.value)} />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-gray-100">
            <div>
              <label className="label">Показания спидометра (в конце) *</label>
              <input type="number" inputMode="decimal" min="0" step="0.1" className={`input ${odoError ? 'border-primary-500' : ''}`} value={odometer} onChange={(e) => setOdometer(e.target.value)} required />
            </div>
            <div>
              <label className="label">Пройдено км. (город)</label>
              <input type="number" inputMode="decimal" min="0" step="0.1" className="input" value={cityKm} onChange={(e) => setCityKm(e.target.value)} placeholder="0" />
            </div>
            <div>
              <label className="label">Пройдено км. (загород)</label>
              <input type="number" inputMode="decimal" min="0" step="0.1" className="input" value={highwayKm} onChange={(e) => setHighwayKm(e.target.value)} placeholder="0" />
            </div>
          </div>
          {odoError && <p className="text-primary-700 text-sm font-semibold">Спидометр в конце не может быть меньше, чем в начале.</p>}
          <p className="text-xs text-gray-500">Всего пройдено: <strong>{totalKm || 0} км.</strong> (подсчитывается автоматически)</p>
        </div>

        {/* Блок 4: Работа автомобиля */}
        <div className="card space-y-4">
          <h3 className="font-semibold text-gray-800 flex items-center gap-2"><Gauge size={18} /> Работа пожарного автомобиля</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="label">С насосом (мин.)</label>
              <input type="number" inputMode="decimal" min="0" step="0.5" className="input" value={pumpMin} onChange={(e) => setPumpMin(e.target.value)} placeholder="0" />
            </div>
            <div>
              <label className="label">Без насоса (мин.)</label>
              <input type="number" inputMode="decimal" min="0" step="0.5" className="input" value={noPumpMin} onChange={(e) => setNoPumpMin(e.target.value)} placeholder="0" />
            </div>
            <div>
              <label className="label">При смене караула (мин.)</label>
              <input type="number" inputMode="decimal" min="0" step="0.5" className="input" value={shiftDutyMin} onChange={(e) => setShiftDutyMin(e.target.value)} placeholder="0" />
            </div>
          </div>
          {selectedVehicle?.shift_minutes != null && selectedVehicle.shift_minutes > 0 && (
            <button type="button" onClick={addShiftDuty}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold bg-primary-700 text-white hover:bg-primary-800">
              <Clock size={16} /> + Добавить смену караула ({selectedVehicle.shift_minutes} мин.)
            </button>
          )}
        </div>

        {/* Блок 5: Топливо и остатки на конец */}
        <div className="card space-y-4">
          <h3 className="font-semibold text-gray-800 flex items-center gap-2"><Fuel size={18} /> Заправка и итоги</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Заправлено топлива</label>
              <input type="number" inputMode="decimal" min="0" step="0.1" className="input" value={fuelFilled} onChange={(e) => setFuelFilled(e.target.value)} placeholder="0" />
            </div>
          </div>

          <label className="flex items-center gap-3 rounded-xl bg-stone-100 px-4 py-3 cursor-pointer select-none">
            <input type="checkbox" className="w-5 h-5 accent-primary-600" checked={manualLeftOn}
              onChange={(e) => { setManualLeftOn(e.target.checked); if (!e.target.checked) setManualLeft('') }} />
            <span className="font-semibold text-sm">Ввести остаток в баке вручную (по замеру)</span>
          </label>
          
          {manualLeftOn && (
            <div>
              <label className="label">Фактический остаток в баке, л *</label>
              <input type="number" inputMode="decimal" min="0" step="0.1" className="input" value={manualLeft}
                onChange={(e) => setManualLeft(e.target.value)} placeholder={preview ? calcLeft.toFixed(2) : '0'} required />
              {preview && manualLeft !== '' && (
                <p className="text-sm text-gray-500 mt-1.5">
                  По расчёту: {calcLeft.toFixed(2)} л, разница: {(parseFloat(manualLeft) - calcLeft > 0 ? '+' : '') + (parseFloat(manualLeft) - calcLeft).toFixed(2)} л.
                  Следующие выезды будут считаться от введённого остатка.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Итоговый расчёт */}
        {vehicleId && (
          <div className="card bg-primary-50 border-primary-200">
            <h3 className="font-semibold text-primary-900 flex items-center gap-2 mb-3">
              <Calculator size={18} /> Результат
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
                    <div className="text-lg font-bold text-gray-800">{startVal.toFixed(2)} л</div>
                  </div>
                  <div className="bg-white rounded-lg p-3 border border-primary-100">
                    <div className="text-xs text-gray-500">Фактически израсходовано</div>
                    <div className="text-lg font-bold text-primary-700">{preview.fuel_used.toFixed(2)} л</div>
                  </div>
                  <div className="bg-white rounded-lg p-3 border border-primary-100">
                    <div className="text-xs text-gray-500">Заправлено топлива</div>
                    <div className="text-lg font-bold text-gray-800">{(parseFloat(fuelFilled) || 0).toFixed(2)} л</div>
                  </div>
                  <div className={`rounded-lg p-3 border ${
                    calcLeft < 0 ? 'bg-red-50 border-red-200' : 'bg-white border-primary-100'}`}>
                    <div className="text-xs text-gray-500">{manualLeftOn ? 'Остаток (вручную)' : 'Остаток в баке'}</div>
                    <div className={`text-lg font-bold ${calcLeft < 0 ? 'text-red-700' : 'text-green-700'}`}>
                      {(manualLeftOn && manualLeft !== '' ? parseFloat(manualLeft) : calcLeft).toFixed(2)} л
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
          </div>
        )}

        <button type="submit" className="btn-primary w-full sm:w-auto sm:min-w-[200px]" disabled={saving || !vehicleId}>
          <Save size={20} /> {saving ? 'Сохранение...' : 'Сохранить выезд'}
        </button>
      </form>
    </div>
  )
}
