import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { AlertCircle, CalendarCheck, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import type { MonthOpeningSave, Vehicle, VehicleCard, VehicleCardTrip } from '@/types/database'
import VehicleTabs from '@/components/vehicle/VehicleTabs'
import VehicleCardHeader from '@/components/vehicle/VehicleCardHeader'
import VehicleTripsTable from '@/components/vehicle/VehicleTripsTable'
import TripForm, { type TripPayload } from '@/components/vehicle/TripForm'
import {
  currentMonth,
  fmtNum,
  loadVehicleCards,
  monthLabel,
  saveMonthOpening,
  shiftMonth,
  type RpcError,
} from '@/lib/vehicleCard'

function errorText(message: string): string {
  if (message.includes('отрицательным')) return 'Остаток топлива не может быть отрицательным'
  if (message.includes('превышает ёмкость')) return 'Остаток топлива превышает ёмкость бака'
  if (message.includes('закрыт')) return 'Период закрыт для редактирования'
  if (message.includes('больше, чем на начало')) return 'Спидометр на конец меньше, чем на начало'
  return message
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
  const [formToken, setFormToken] = useState(0)
  const [justSavedId, setJustSavedId] = useState<string | null>(null)

  useEffect(() => {
    if (!profile) return
    let cancelled = false
    async function load() {
      setLoadingVehicles(true)
      let query = supabase
        .from('vehicles')
        .select('*, unit:units(*)')
        .eq('is_active', true)
        .order('plate')
      if (!isAdmin && accessibleUnitIds.length > 0) query = query.in('unit_id', accessibleUnitIds)
      const { data, error } = await query
      if (cancelled) return
      if (error) {
        toast.error('Не удалось загрузить технику')
        console.error(error)
      } else {
        setVehicles((data as Vehicle[]) || [])
      }
      setLoadingVehicles(false)
    }
    load()
    return () => {
      cancelled = true
    }
  }, [profile, isAdmin, accessibleUnitIds])

  const reloadCards = useCallback(async () => {
    if (vehicles.length === 0) return
    const result = await loadVehicleCards(
      vehicles.map((v) => v.id),
      month
    )
    setCards(result.cards)
    setViaRpc(result.viaRpc)
    setRpcError(result.error ?? null)
  }, [vehicles, month])

  useEffect(() => {
    if (vehicles.length === 0) {
      setCards({})
      return
    }
    let cancelled = false
    setLoadingCards(true)
    loadVehicleCards(
      vehicles.map((v) => v.id),
      month
    ).then((result) => {
      if (cancelled) return
      setCards(result.cards)
      setViaRpc(result.viaRpc)
      setRpcError(result.error ?? null)
      setLoadingCards(false)
    })
    return () => {
      cancelled = true
    }
  }, [vehicles, month])

  const activeVehicle = useMemo(
    () => vehicles.find((v) => v.id === vehicleParam) ?? vehicles[0] ?? null,
    [vehicles, vehicleParam]
  )
  const activeCard = activeVehicle ? cards[activeVehicle.id] : undefined

  useEffect(() => {
    if (vehicles.length === 0) return
    if (vehicles.some((v) => v.id === vehicleParam)) return
    setSearchParams({ m: month, v: vehicles[0].id }, { replace: true })
  }, [vehicles, vehicleParam, month, setSearchParams])

  const canEditVehicle =
    !!activeVehicle &&
    (isAdmin || (!!activeVehicle.unit_id && accessibleUnitIds.includes(activeVehicle.unit_id)))

  const canEditTrip = (trip: VehicleCardTrip) =>
    isAdmin || isChief || (!!user?.id && trip.created_by === user.id)

  const selectVehicle = (id: string) => {
    setEditingTrip(null)
    setSearchParams({ m: month, v: id })
  }

  const changeMonth = (value: string) => {
    if (!value) return
    setEditingTrip(null)
    setSearchParams({ m: value, v: activeVehicle?.id ?? vehicleParam })
  }

  const handleSubmit = async (payload: TripPayload) => {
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
      ...(payload.fuel_left_manual
        ? { fuel_left_manual: true, fuel_left: payload.fuel_left }
        : {}),
    }

    let message: string | null = null
    let saved: { id?: string; fuel_used: number | null; fuel_left: number | null } | null = null

    if (editingTrip) {
      const { data, error } = await supabase
        .from('trips')
        .update({
          ...body,
          updated_by: user?.id ?? null,
          fuel_used_manual: false,
          fuel_used_reason: null,
        })
        .eq('id', editingTrip.id)
        .select('id, fuel_used, fuel_left')
        .maybeSingle()
      message = error ? error.message : null
      saved = data
    } else {
      const { data, error } = await supabase
        .from('trips')
        .insert({ ...body, created_by: user?.id ?? null })
        .select('id, fuel_used, fuel_left')
        .single()
      message = error ? error.message : null
      saved = data
    }

    setSaving(false)

    if (message) {
      toast.error(errorText(message))
      console.error(message)
      return
    }

    toast.success(
      `Выезд сохранён. Расход: ${fmtNum(saved?.fuel_used ?? 0)} л, остаток: ${fmtNum(saved?.fuel_left ?? 0)} л`
    )
    setEditingTrip(null)
    if (saved?.id) setJustSavedId(saved.id)
    setFormToken((t) => t + 1)
    await reloadCards()
  }

  const handleDelete = async (trip: VehicleCardTrip) => {
    if (!window.confirm(`Удалить выезд от ${trip.trip_date.slice(8, 10)}.${trip.trip_date.slice(5, 7)}.${trip.trip_date.slice(0, 4)}? Остатки следующих выездов будут пересчитаны.`)) {
      return
    }
    const { error } = await supabase.from('trips').delete().eq('id', trip.id)
    if (error) {
      toast.error(errorText(error.message))
      return
    }
    toast.success('Выезд удалён')
    setEditingTrip(null)
    setFormToken((t) => t + 1)
    await reloadCards()
  }

  const handleAddShiftDuty = async () => {
    const today = new Date().toISOString().split('T')[0]
    const todayFormatted = new Date().toLocaleDateString('ru-RU')

    if (!window.confirm(`Проставить смену караула на сегодня (${todayFormatted}) для всех ${vehicles.length} машин?`)) {
      return
    }

    let successCount = 0
    let errorCount = 0

    for (const vehicle of vehicles) {
      const shiftMinutes = vehicle.shift_minutes ?? 5

      const { error } = await supabase
        .from('trips')
        .insert({
          vehicle_id: vehicle.id,
          trip_date: today,
          work_description: 'Смена караула',
          city_km: 0,
          highway_km: 0,
          pump_min: 0,
          no_pump_min: 0,
          shift_duty_min: shiftMinutes,
          odometer: 0,
          odometer_start: 0,
          fuel_start: 0,
          fuel_start_manual: false,
          fuel_filled: 0,
          season_override: null,
          created_by: user?.id ?? null,
        })

      if (error) {
        console.error(`Ошибка для ${vehicle.plate}:`, error)
        errorCount++
      } else {
        successCount++
      }
    }

    if (successCount > 0) {
      toast.success(`Смена караула добавлена для ${successCount} машин`)
    }
    if (errorCount > 0) {
      toast.error(`Ошибок: ${errorCount} (возможно, выезд уже существует)`)
    }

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
    const { error } = await saveMonthOpening(
      activeVehicle.id,
      month,
      next,
      user?.id ?? null,
      activeCard?.balance_id ?? null
    )
    setSaving(false)

    if (error) {
      toast.error(`Не удалось сохранить: ${error}`)
      return
    }
    toast.success(
      payload.scope === 'next'
        ? `Зафиксировано как начало ${monthLabel(shiftMonth(month, 1))}`
        : 'Показания месяца сохранены'
    )
    await reloadCards()
  }

  if (loadingVehicles) {
    return (
      <div className="flex justify-center py-12">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary-200 border-t-primary-700" />
      </div>
    )
  }

  if (vehicles.length === 0) {
    return (
      <div className="card py-12 text-center">
        <AlertCircle className="mx-auto mb-3 h-12 w-12 text-gray-400" />
        <p className="text-lg text-gray-600">Нет доступной техники</p>
        <p className="mt-1 text-sm text-gray-500">Обратитесь к администратору для добавления машин</p>
      </div>
    )
  }

  const trips = activeCard?.trips ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="page-title">Эксплуатационные карточки — ввод выезда</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-[#b3a49e]">
            Выберите автомобиль на вкладке, заполните выезд и проверьте месячные показатели.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            className="btn-secondary !min-h-[44px] !px-3"
            aria-label="Предыдущий месяц"
            onClick={() => changeMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft size={18} />
          </button>
          <input
            aria-label="Отчётный месяц"
            type="month"
            className="input max-w-[180px]"
            value={month}
            onChange={(e) => changeMonth(e.target.value)}
          />
          <button
            type="button"
            className="btn-secondary !min-h-[44px] !px-3"
            aria-label="Следующий месяц"
            onClick={() => changeMonth(shiftMonth(month, 1))}
          >
            <ChevronRight size={18} />
          </button>
          <button
            type="button"
            className="btn-secondary !min-h-[44px] !px-3"
            aria-label="Обновить"
            onClick={() => reloadCards()}
            disabled={loadingCards}
          >
            <RefreshCw size={17} className={loadingCards ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            className="btn-primary !min-h-[44px] !px-3"
            onClick={handleAddShiftDuty}
            title="Проставить смену караула на сегодня для всех машин"
          >
            <CalendarCheck size={17} />
          </button>
        </div>
      </div>

      <VehicleTabs
        vehicles={vehicles}
        cards={cards}
        activeId={activeVehicle?.id ?? ''}
        onSelect={selectVehicle}
      />

      {!viaRpc && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 dark:border-[#6b5420] dark:bg-[#3a2a12] dark:text-[#ffdb92]">
          {rpcError?.code === 'PGRST202' ? (
            <>
              Функция карточек в базе ещё не создана — данные собираются по одной машине. Примените
              миграцию 20261209000002_vehicle_card_month_robust.sql в Supabase, чтобы карточки
              загружались одним запросом.
            </>
          ) : (
            <>
              Карточки показаны в запасном режиме (собраны по одной машине). Ошибка вызова функции
              карточек: {rpcError?.message ?? 'неизвестная ошибка'}
              {rpcError?.code ? ' (код ' + rpcError.code + ')' : ''}. Текст ошибки нужно передать
              разработчику.
            </>
          )}
        </div>
      )}

      {activeVehicle && (
        <>
          <VehicleCardHeader
            vehicle={activeVehicle}
            card={activeCard}
            month={month}
            busy={saving}
            onSaveOpening={handleSaveOpening}
          />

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
          />

          <VehicleTripsTable
            trips={trips}
            canEdit={canEditTrip}
            canDelete={canEditTrip}
            onEdit={(trip) => {
              setEditingTrip(trip)
              window.scrollTo({ top: 0, behavior: 'smooth' })
            }}
            onDelete={handleDelete}
            editingId={editingTrip?.id ?? null}
            justSavedId={justSavedId}
          />
        </>
      )}
    </div>
  )
}
