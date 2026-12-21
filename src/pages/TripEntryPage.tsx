import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { currentMonth, fmtNum, loadVehicleCards, monthLabel, saveMonthOpening, shiftMonth, type RpcError } from '@/lib/vehicleCard'

function errorText(message: string): string {
  if (message.includes('отрицательным')) return 'Остаток топлива не может быть отрицательным'
  if (message.includes('превышает ёмкость')) return 'Остаток топлива превышает ёмкость бака'
  if (message.includes('закрыт')) return 'Период закрыт для редактирования'
  if (message.includes('больше, чем на начало')) return 'Спидометр на конец меньше, чем на начало'
  return message
}

/** Локальная дата пользователя в формате ГГГГ-ММ-ДД (без UTC-сдвига). */
function localToday(): { iso: string; label: string } {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return { iso: `${y}-${m}-${d}`, label: `${d}.${m}.${y}` }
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
  const [addingShift, setAddingShift] = useState(false)
  const addingShiftRef = useRef(false)
  const [editingTrip, setEditingTrip] = useState<VehicleCardTrip | null>(null)
  const [justSavedId, setJustSavedId] = useState<string | null>(null)
  const [formToken, setFormToken] = useState(0)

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
  const canBulkShift = !!profile?.is_active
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
    if (addingShiftRef.current || !canBulkShift || !canEditVehicle) return

    const { iso: today, label: todayFormatted } = localToday()
    const eligible = vehicles.filter((v) => (v.shift_minutes ?? 0) > 0)

    if (eligible.length === 0) {
      toast('Нет техники с нормой смены')
      return
    }

    if (!window.confirm(
      `Создать смену караула на ${todayFormatted} для техники с нормой смены (${eligible.length} ед.)?\n` +
      'Уже проставленные смены, закрытые месяцы, недоступная техника и машины без остатка топлива будут пропущены.'
    )) {
      return
    }

    addingShiftRef.current = true
    setAddingShift(true)
    try {
      let created = 0
      let skipped = 0
      let noFuel = 0
      let failed = 0
      let lastError = ''
      const applyResult = (data: unknown) => {
        const res = data as { created?: number; skipped?: number; skipped_no_fuel?: number; skipped_error?: number } | null
        created += Number(res?.created ?? 0)
        skipped += Number(res?.skipped ?? 0)
        noFuel += Number(res?.skipped_no_fuel ?? 0)
        failed += Number(res?.skipped_error ?? 0)
      }

      const { data, error } = await supabase.rpc('bulk_shift_duty', {
        p_vehicle_ids: eligible.map((v) => v.id),
        p_trip_date: today,
      })

      if (!error) {
        applyResult(data)
      } else {
        // Пакетный вызов мог упасть целиком из-за одной машины (например,
        // в баке 0 л). Повторяем по одной, чтобы остальным смены создались.
        console.warn('bulk_shift_duty:', error.message)
        for (const v of eligible) {
          const one = await supabase.rpc('bulk_shift_duty', {
            p_vehicle_ids: [v.id],
            p_trip_date: today,
          })
          if (!one.error) {
            applyResult(one.data)
          } else if (one.error.message.includes('отрицательным')) {
            skipped += 1
            noFuel += 1
          } else {
            skipped += 1
            failed += 1
            lastError = one.error.message
            console.warn('bulk_shift_duty:', v.plate, one.error.message)
          }
        }
      }

      const details = [
        noFuel > 0 ? `без топлива: ${noFuel}` : '',
        failed > 0 ? `не удалось: ${failed}` : '',
      ].filter(Boolean).join(', ')
      const skippedText = `пропущено: ${skipped}${details ? ` (${details})` : ''}`

      if (created > 0) {
        toast.success(`Создано смен: ${created}${skipped > 0 ? ` · ${skippedText}` : ''}`)
      } else if (failed > 0 && lastError) {
        toast.error(`Ошибка: ${errorText(lastError)}`)
      } else if (noFuel > 0) {
        toast(`Смены не созданы: нет топлива (${noFuel} ед.)`)
      } else {
        toast(`Смены не созданы: ${skippedText}`)
      }

      if (month !== currentMonth()) {
        changeMonth(currentMonth())
      } else {
        await reloadCards()
      }
    } finally {
      addingShiftRef.current = false
      setAddingShift(false)
    }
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

  if (loadingVehicles) return <div className="flex justify-center py-12"><div className="h-10 w-10 animate-spin rounded-full border-4 border-primary-200 border-t-primary-700" /></div>
  if (vehicles.length === 0) return (
    <div className="card py-12 text-center">
      <AlertCircle className="mx-auto mb-3 h-12 w-12 text-gray-400" />
      <p className="text-lg text-gray-600">Нет доступной техники</p>
      <p className="mt-1 text-sm text-gray-500">Обратитесь к администратору</p>
    </div>
  )

  const trips = activeCard?.trips ?? []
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
              onAddShiftDuty={canBulkShift && canEditVehicle ? handleAddShiftDuty : undefined}
              shiftBusy={addingShift}
              onChangeMonth={changeMonth}
              eligibleCount={vehicles.filter((v) => (v.shift_minutes ?? 0) > 0).length}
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

           {/* Spacer под фиксированное мобильное нижнее меню */}
      <div aria-hidden className="h-24 md:hidden" />
    </div>
  )
}
