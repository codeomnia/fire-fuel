import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { AlertCircle, RefreshCw } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import type { MonthOpeningSave, Vehicle, VehicleCard, VehicleCardTrip } from '@/types/database'
import VehicleTabs from '@/components/vehicle/VehicleTabs'
import VehicleCardHeader from '@/components/vehicle/VehicleCardHeader'
import VehicleTripsTable from '@/components/vehicle/VehicleTripsTable'
import TripForm, { type TripPayload } from '@/components/vehicle/TripForm'
import BatchShiftModal from '@/components/vehicle/BatchShiftModal'
import { currentMonth, fmtNum, loadVehicleCards, monthLabel, saveMonthOpening, shiftMonth, type RpcError } from '@/lib/vehicleCard'

function errorText(message: string): string {
  if (message.includes('отрицательным')) return 'Остаток топлива не может быть отрицательным'
  if (message.includes('превышает ёмкость')) return 'Остаток топлива превышает ёмкость бака'
  if (message.includes('закрыт')) return 'Период закрыт для редактирования'
  if (message.includes('больше, чем на начало')) return 'Спидометр на конец меньше, чем на начало'
  return message
}

// Прокрутка к форме ввода (не к заголовку страницы)
function scrollToForm() {
  const el = document.getElementById('trip-form-anchor')
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  } else {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
}

export default function TripEntryPage() {
  const { profile, isAdmin, isChief, user, accessibleUnitIds } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()

  const monthParam = searchParams.get('m')
  const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : currentMonth()
  const vehicleParam = searchParams.get('v') ?? ''

  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [cards, setCards] = useState<Record<string, VehicleCard>>({})
  const [viaRpc, setViaRpc] = useState(true)
  const [rpcError, setRpcError] = useState<RpcError | null>(null)
  const [loadingVehicles, setLoadingVehicles] = useState(true)
  const [loadingCards, setLoadingCards] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editingTrip, setEditingTrip] = useState<VehicleCardTrip | null>(null)
  const [justSavedId, setJustSavedId] = useState<string | null>(null)
  const [formToken, setFormToken] = useState(0)
  const [batchShiftOpen, setBatchShiftOpen] = useState(false)

  useEffect(() => {
    if (!profile) return
    let cancelled = false
    async function load() {
      setLoadingVehicles(true)
      let query = supabase.from('vehicles').select('*, unit:units(*)').eq('is_active', true).order('plate')
      if (!isAdmin && accessibleUnitIds.length > 0) query = query.in('unit_id', accessibleUnitIds)
      const { data, error } = await query
      if (cancelled) return
      if (error) { toast.error('Не удалось загрузить технику'); console.error(error) }
      else setVehicles((data as Vehicle[]) || [])
      setLoadingVehicles(false)
    }
    load()
    return () => { cancelled = true }
  }, [profile, isAdmin, accessibleUnitIds])

  const reloadCards = useCallback(async () => {
    if (vehicles.length === 0) return
    const result = await loadVehicleCards(vehicles.map((v) => v.id), month)
    setCards(result.cards)
    setViaRpc(result.viaRpc)
    setRpcError(result.error ?? null)
  }, [vehicles, month])

  useEffect(() => {
    if (vehicles.length === 0) { setCards({}); return }
    let cancelled = false
    setLoadingCards(true)
    loadVehicleCards(vehicles.map((v) => v.id), month).then((result) => {
      if (cancelled) return
      setCards(result.cards)
      setViaRpc(result.viaRpc)
      setRpcError(result.error ?? null)
      setLoadingCards(false)
    })
    return () => { cancelled = true }
  }, [vehicles, month])

  const activeVehicle = useMemo(() => vehicles.find((v) => v.id === vehicleParam) ?? vehicles[0] ?? null, [vehicles, vehicleParam])
  const activeCard = activeVehicle ? cards[activeVehicle.id] : undefined

  useEffect(() => {
    if (vehicles.length === 0) return
    if (vehicles.some((v) => v.id === vehicleParam)) return
    setSearchParams({ m: month, v: vehicles[0].id }, { replace: true })
  }, [vehicles, vehicleParam, month, setSearchParams])

  const canEditVehicle = !!activeVehicle && (isAdmin || (!!activeVehicle.unit_id && accessibleUnitIds.includes(activeVehicle.unit_id)))
  const canEditTrip = (trip: VehicleCardTrip) => isAdmin || isChief || (!!user?.id && trip.created_by === user.id)

  const selectVehicle = (id: string) => { setEditingTrip(null); setSearchParams({ m: month, v: id }) }
  const changeMonth = (value: string) => { if (!value) return; setEditingTrip(null); setSearchParams({ m: value, v: activeVehicle?.id ?? vehicleParam }) }

  const handleSubmit = async (payload: TripPayload, saveAndNew?: boolean) => {
    if (!activeVehicle) return
    setSaving(true)
    const body = {
      vehicle_id: activeVehicle.id,
      trip_date: payload.trip_date,
      work_description: payload.work_description,
      city_km: payload.city_km,
      highway_km: payload.highway_km,
      pump_min: payload.pump_min,
      no_pump_min: payload.no_pump_min,
      shift_duty_min: payload.shift_duty_min,
      odometer: payload.odometer,
      odometer_start: payload.odometer_start,
      fuel_start: payload.fuel_start,
      fuel_start_manual: payload.fuel_start_manual,
      fuel_filled: payload.fuel_filled,
      season_override: payload.season_override,
      ...(payload.fuel_left_manual ? { fuel_left_manual: true, fuel_left: payload.fuel_left } : {}),
    }
    let message: string | null = null
    let saved: { id?: string; fuel_used: number | null; fuel_left: number | null } | null = null
    if (editingTrip) {
      const { data, error } = await supabase.from('trips').update({ ...body, updated_by: user?.id ?? null, fuel_used_manual: false, fuel_used_reason: null }).eq('id', editingTrip.id).select('id, fuel_used, fuel_left').maybeSingle()
      message = error ? error.message : null; saved = data
    } else {
      const { data, error } = await supabase.from('trips').insert({ ...body, created_by: user?.id ?? null }).select('id, fuel_used, fuel_left').single()
      message = error ? error.message : null; saved = data
    }
    setSaving(false)
    if (message) { toast.error(errorText(message)); console.error(message); return }
    toast.success(`Выезд сохранён. Расход: ${fmtNum(saved?.fuel_used ?? 0)} л, остаток: ${fmtNum(saved?.fuel_left ?? 0)} л`)
    setJustSavedId(saved?.id ?? null)
    if (!saveAndNew) setEditingTrip(null)
    setFormToken((t) => t + 1)
    await reloadCards()
  }

  const handleDelete = async (trip: VehicleCardTrip) => {
    if (!window.confirm(`Удалить выезд от ${trip.trip_date.slice(8, 10)}.${trip.trip_date.slice(5, 7)}.${trip.trip_date.slice(0, 4)}? Остатки следующих выездов будут пересчитаны.`)) return
    const { error } = await supabase.from('trips').delete().eq('id', trip.id)
    if (error) { toast.error(errorText(error.message)); return }
    toast.success('Выезд удалён')
    setEditingTrip(null)
    setFormToken((t) => t + 1)
    await reloadCards()
  }
  const handleAddShiftDuty = async () => {
    const today = new Date().toISOString().split('T')[0]
    const todayFormatted = new Date().toLocaleDateString('ru-RU')

    const eligible = vehicles.filter((v) => (v.shift_minutes ?? 0) > 0)
    const skipped = vehicles.length - eligible.length

    if (!window.confirm(`Создать смену на ${todayFormatted} для ${eligible.length} машин (${skipped} легковых пропущено)?`)) {
      return
    }

    const { data, error } = await supabase.rpc('bulk_shift_duty', {
      p_vehicle_ids: vehicles.map((v) => v.id),
      p_trip_date: today,
    })

    if (error) {
      toast.error(`Ошибка: ${error.message}`)
      return
    }

    toast.success(`Создано: ${data.created} · Пропущено: ${data.skipped}`)
    await reloadCards()
  }
  const handleSaveOpening = async (payload: MonthOpeningSave) => {
    if (!activeVehicle) return
    const next: MonthOpeningSave = { ...payload }
    const hasOpening = activeCard?.has_opening ?? false
    if (!hasOpening) {
      if (payload.scope === 'next') {
        if (next.openingFuel == null) next.openingFuel = activeCard?.closing_fuel ?? 0
        if (next.openingOdometer == null) next.openingOdometer = activeCard?.closing_odometer ?? 0
      } else {
        if (next.openingFuel == null) next.openingFuel = activeCard?.opening_fuel ?? 0
        if (next.openingOdometer == null) next.openingOdometer = activeCard?.opening_odometer ?? 0
      }
    }
    setSaving(true)
    const { error } = await saveMonthOpening(activeVehicle.id, month, next, user?.id ?? null, activeCard?.balance_id ?? null)
    setSaving(false)
    if (error) { toast.error(`Не удалось сохранить: ${error}`); return }
    toast.success(payload.scope === 'next' ? `Зафиксировано как начало ${monthLabel(shiftMonth(month, 1))}` : 'Показания месяца сохранены')
    await reloadCards()
  }

  const handleBatchShift = async (dates: string[], shiftMinutes: number) => {
    if (!activeVehicle) return
    setSaving(true)
    let created = 0; let failed = 0
    for (const date of dates) {
      const { error } = await supabase.from('trips').insert({
        vehicle_id: activeVehicle.id,
        trip_date: date,
        work_description: 'Смена караула',
        city_km: 0, highway_km: 0, pump_min: 0, no_pump_min: 0,
        shift_duty_min: shiftMinutes, fuel_filled: 0,
        created_by: user?.id ?? null,
      })
      if (error) failed++; else created++
    }
    setSaving(false)
    if (created > 0) toast.success(`Создано смен: ${created}${failed > 0 ? `, ошибок: ${failed}` : ''}`)
    else toast.error('Не удалось создать смены')
    setBatchShiftOpen(false)
    setFormToken((t) => t + 1)
    await reloadCards()
  }

  if (loadingVehicles) return <div className="flex justify-center py-12"><div className="h-10 w-10 animate-spin rounded-full border-4 border-primary-200 border-t-primary-700" /></div>
  if (vehicles.length === 0) return (
    <div className="card py-12 text-center">
      <AlertCircle className="mx-auto mb-3 h-12 w-12 text-gray-400" />
      <p className="text-lg text-gray-600">Нет доступной техники</p>
      <p className="mt-1 text-sm text-gray-500">Обратитесь к администратору</p>
    </div>
  )

  const trips = activeCard?.trips ?? []
  const existingShiftDates = trips.filter((t) => t.work_description === 'Смена караула').map((t) => t.trip_date)

  return (
    <div className="space-y-3">
      {/* Чистый верх: только заголовок */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="page-title">Эксплуатационные карточки</h2>
          <p className="mt-0.5 text-sm text-gray-500 dark:text-[#b3a49e]">Выберите автомобиль и введите выезд. Месяц меняется в форме ввода.</p>
        </div>
        <button type="button" className="btn-secondary !min-h-[40px] !px-3" onClick={() => reloadCards()} disabled={loadingCards} title="Обновить данные">
          <RefreshCw size={16} className={loadingCards ? 'animate-spin' : ''} />
        </button>
      </div>

      <VehicleTabs vehicles={vehicles} cards={cards} activeId={activeVehicle?.id ?? ''} onSelect={selectVehicle} />

      {!viaRpc && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 dark:border-[#6b5420] dark:bg-[#3a2a12] dark:text-[#ffdb92]">
          {rpcError?.code === 'PGRST202' ? 'Функция карточек в базе ещё не создана. Примените миграцию vehicle_cards_month в Supabase.' : `Карточки в запасном режиме. Ошибка: ${rpcError?.message ?? 'неизвестная'}${rpcError?.code ? ` (${rpcError.code})` : ''}`}
        </div>
      )}

      {activeVehicle && (
        <>
          <VehicleCardHeader vehicle={activeVehicle} card={activeCard} month={month} busy={saving} onSaveOpening={handleSaveOpening} />

          {/* Якорь для прокрутки к форме */}
          <div id="trip-form-anchor" className="scroll-mt-2">
            <TripForm
              key={`${activeVehicle.id}-${formToken}`}
              vehicle={activeVehicle}
              card={activeCard}
              month={month}
              editing={editingTrip}
              canEdit={canEditVehicle}
              busy={saving}
              onSubmit={handleSubmit}
              onCancelEdit={() => setEditingTrip(null)}
              onOpenBatchShift={() => setBatchShiftOpen(true)}
              onChangeMonth={changeMonth}
            />
          </div>

          <VehicleTripsTable
            trips={trips}
            canEdit={canEditTrip}
            canDelete={canEditTrip}
            editingId={editingTrip?.id ?? null}
            justSavedId={justSavedId}
            onEdit={(trip) => { setEditingTrip(trip); scrollToForm() }}
            onDelete={handleDelete}
          />
        </>
      )}

      {batchShiftOpen && activeVehicle && (
        <BatchShiftModal
          vehicle={activeVehicle}
          month={month}
          existingShiftDates={existingShiftDates}
          onClose={() => setBatchShiftOpen(false)}
          onConfirm={handleBatchShift}
          busy={saving}
        />
      )}

      {/* Spacer под фиксированное мобильное нижнее меню */}
      <div aria-hidden className="h-24 md:hidden" />
    </div>
  )
}
