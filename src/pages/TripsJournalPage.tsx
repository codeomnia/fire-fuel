import { useState, useEffect, useCallback, FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import type { ControlPointWarningIssue, ControlPointWarnings, Trip, Vehicle } from '@/types/database'
import { currentMonth, monthLabel } from '@/lib/vehicleCard'
import toast from 'react-hot-toast'
import { format, parseISO } from 'date-fns'
import { Search, ChevronLeft, ChevronRight, Filter, Trash2, Pencil, X, Save, AlertTriangle, Info } from 'lucide-react'
import SearchCombobox, { type ComboOption } from '@/components/SearchCombobox'

const PAGE_SIZE = 20

const WORK_PRESETS = [
  'Смена караула', 'Пожар', 'ПТУ', 'Занятия', 'ПТЗ', 'Прочее',
]

function tripKind(description: string): { label: string; cls: string } {
  const d = (description || '').toLowerCase()
  if (d.startsWith('смена')) return { label: 'Смена', cls: 'badge-shift' }
  if (d.startsWith('пожар')) return { label: 'Пожар', cls: 'badge-fire' }
  if (d.startsWith('пту')) return { label: 'ПТУ', cls: 'badge-ptu' }
  if (d.startsWith('занятие')) return { label: 'Занятия', cls: 'badge-training' }
  if (d.startsWith('птз')) return { label: 'ПТЗ', cls: 'badge-ptz' }
  return { label: 'Прочее', cls: 'badge-other' }
}

export default function TripsJournalPage() {
  const { profile, isAdmin, isChief, user, accessibleUnitIds } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const paramsKey = searchParams.toString()
  const [trips, setTrips] = useState<Trip[]>([])
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [loading, setLoading] = useState(true)
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(0)

  const [vehicleId, setVehicleId] = useState(() => searchParams.get('vehicle') ?? '')
  const [vehicleText, setVehicleText] = useState('')
  const [unitId, setUnitId] = useState(() => searchParams.get('unit') ?? '')
  const [units, setUnits] = useState<{ id: string; name: string }[]>([])
  const [dateFrom, setDateFrom] = useState(() => searchParams.get('from') ?? '')
  const [dateTo, setDateTo] = useState(() => searchParams.get('to') ?? '')
  const [noOrder, setNoOrder] = useState(() => {
    const value = searchParams.get('no_order')
    return value === '1' || value === 'true'
  })
  const [search, setSearch] = useState('')

  const canFilterUnits = isAdmin || profile?.role === 'upo_chief'

  const [editTrip, setEditTrip] = useState<Trip | null>(null)
  const [saving, setSaving] = useState(false)
  const [eDate, setEDate] = useState('')
  const [eWork, setEWork] = useState('')
  const [eCityKm, setECityKm] = useState('')
  const [eHighwayKm, setEHighwayKm] = useState('')
  const [ePump, setEPump] = useState('')
  const [eNoPump, setENoPump] = useState('')
  const [eShift, setEShift] = useState('')
  const [eOdometer, setEOdometer] = useState('')
  const [eFilled, setEFilled] = useState('')

  // Новые состояния для превью расчёта
  const [prevFuelLeft, setPrevFuelLeft] = useState<number | null>(null)
  const [tankCapacity, setTankCapacity] = useState<number | null>(null)
  const [previewUsed, setPreviewUsed] = useState<number | null>(null)
  const [previewLeft, setPreviewLeft] = useState<number | null>(null)
  const [controlWarnings, setControlWarnings] = useState<ControlPointWarningIssue[]>([])

  const canEditTrip = (t: Trip) => {
    if (isAdmin || isChief) return true
    return Boolean(user?.id && t.created_by === user.id)
  }

  useEffect(() => {
    if (!canFilterUnits) {
      setUnits([])
      setUnitId('')
      return
    }
    supabase
      .from('units')
      .select('id, name')
      .eq('is_active', true)
      .order('name')
      .then(({ data }) => setUnits(data ?? []))
  }, [canFilterUnits])

  useEffect(() => {
    async function loadVehicles() {
      let query = supabase
        .from('vehicles')
        .select('id, plate, brand, vehicle_type, unit_id, tank_capacity')
        .eq('is_active', true)
        .order('plate')

      if (!canFilterUnits && accessibleUnitIds.length > 0) {
        query = query.in('unit_id', accessibleUnitIds)
      }

      const { data } = await query
      setVehicles((data as Vehicle[]) || [])
    }
    if (profile) loadVehicles()
  }, [profile, canFilterUnits, accessibleUnitIds])

  // URL-параметры из «Сводки»: from, to, vehicle, unit, no_order.
  useEffect(() => {
    const nextVehicle = searchParams.get('vehicle') ?? ''
    const nextUnit = searchParams.get('unit') ?? ''
    const nextFrom = searchParams.get('from') ?? ''
    const nextTo = searchParams.get('to') ?? ''
    const nextNoOrder = ['1', 'true'].includes(searchParams.get('no_order') ?? '')
    setVehicleId((prev) => (prev === nextVehicle ? prev : nextVehicle))
    setVehicleText((prev) => (nextVehicle !== vehicleId ? '' : prev))
    setUnitId((prev) => (prev === nextUnit ? prev : nextUnit))
    setDateFrom((prev) => (prev === nextFrom ? prev : nextFrom))
    setDateTo((prev) => (prev === nextTo ? prev : nextTo))
    setNoOrder((prev) => (prev === nextNoOrder ? prev : nextNoOrder))
    setPage(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramsKey])

  useEffect(() => {
    if (!vehicleId) return
    const found = vehicles.find((v) => v.id === vehicleId)
    if (found && vehicleText !== found.plate) setVehicleText(found.plate)
  }, [vehicleId, vehicles, vehicleText])

  const loadTrips = useCallback(async () => {
    setLoading(true)

    let query = supabase
      .from('v_trips_detailed')
      .select('*', { count: 'exact' })
      .order('trip_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)

    if (!canFilterUnits && accessibleUnitIds.length > 0) {
      query = query.in('unit_id', accessibleUnitIds)
    }

    if (vehicleId) query = query.eq('vehicle_id', vehicleId)
    if (unitId) query = query.eq('unit_id', unitId)
    if (dateFrom) query = query.gte('trip_date', dateFrom)
    if (dateTo) query = query.lte('trip_date', dateTo)
    if (noOrder) query = query.is('applied_order_id', null)
    if (search.trim()) {
      query = query.ilike('work_description', `%${search.trim()}%`)
    }

    const { data, error, count } = await query

    if (error) {
      toast.error('Ошибка загрузки журнала')
      console.error(error)
    } else {
      setTrips((data as Trip[]) || [])
      setTotalCount(count ?? 0)
    }
    setLoading(false)
  }, [page, vehicleId, unitId, dateFrom, dateTo, noOrder, search, canFilterUnits, accessibleUnitIds])

  const openEdit = async (t: Trip) => {
    setEditTrip(t)
    setEDate(t.trip_date)
    setEWork(t.work_description || '')
    setECityKm(String(t.city_km ?? 0))
    setEHighwayKm(String(t.highway_km ?? 0))
    setEPump(String(t.pump_min ?? 0))
    setENoPump(String(t.no_pump_min ?? 0))
    setEShift(String(t.shift_duty_min ?? 0))
    setEOdometer(String(t.odometer ?? 0))
    setEFilled(String(t.fuel_filled ?? 0))

    // Загружаем предыдущий остаток и ёмкость бака для превью
    try {
      const [prevRes, vehRes] = await Promise.all([
        supabase.rpc('get_previous_fuel_left', {
          p_vehicle_id: t.vehicle_id,
          p_trip_date: t.trip_date,
          p_exclude_trip_id: t.id,
        }),
        supabase
          .from('vehicles')
          .select('tank_capacity')
          .eq('id', t.vehicle_id)
          .single(),
      ])
      setPrevFuelLeft(prevRes.data ?? null)
      setTankCapacity(vehRes.data?.tank_capacity ?? null)
    } catch (err) {
      console.error('Ошибка загрузки данных для превью:', err)
      setPrevFuelLeft(null)
      setTankCapacity(null)
    }
  }

   // Пересчёт превью при изменении полей
  useEffect(() => {
    if (!editTrip) {
      setPreviewUsed(null)
      setPreviewLeft(null)
      return
    }

    if (prevFuelLeft === null) {
      setPreviewUsed(null)
      setPreviewLeft(null)
      return
    }

    const filled = parseFloat(eFilled) || 0
    const currentUsed = editTrip.fuel_used ?? 0
    const projectedLeft = prevFuelLeft + filled - currentUsed

    setPreviewUsed(currentUsed)
    setPreviewLeft(projectedLeft)
  }, [editTrip, eFilled, prevFuelLeft])

  const closeEdit = () => {
    setEditTrip(null)
    setPrevFuelLeft(null)
    setTankCapacity(null)
    setPreviewUsed(null)
    setPreviewLeft(null)
  }

  const saveEdit = async (e: FormEvent) => {
    e.preventDefault()
    if (!editTrip) return
    if (!eWork.trim()) {
      toast.error('Укажите характер выезда')
      return
    }
    if (!eOdometer || parseFloat(eOdometer) < 0) {
      toast.error('Укажите показания спидометра')
      return
    }

    // Предупреждение перед сохранением, если прогноз отрицательный
    if (previewLeft !== null && previewLeft < 0) {
      const confirmed = window.confirm(
        `⚠️ Внимание! После сохранения остаток топлива составит ${previewLeft.toFixed(2)} л (отрицательное значение).\n\n` +
        `Это может указывать на ошибку во введённых данных.\n\n` +
        `Продолжить сохранение?`
      )
      if (!confirmed) return
    }

    // Предупреждение, если остаток превышает ёмкость бака
    if (previewLeft !== null && tankCapacity !== null && previewLeft > tankCapacity) {
      const confirmed = window.confirm(
        `⚠️ Внимание! После сохранения остаток топлива составит ${previewLeft.toFixed(2)} л, ` +
        `что превышает ёмкость бака (${tankCapacity} л).\n\n` +
        `Продолжить сохранение?`
      )
      if (!confirmed) return
    }

    setSaving(true)
    const payload = {
      trip_date: eDate,
      work_description: eWork.trim(),
      city_km: parseFloat(eCityKm) || 0,
      highway_km: parseFloat(eHighwayKm) || 0,
      pump_min: parseFloat(ePump) || 0,
      no_pump_min: parseFloat(eNoPump) || 0,
      shift_duty_min: parseFloat(eShift) || 0,
      odometer: parseFloat(eOdometer),
      fuel_filled: parseFloat(eFilled) || 0,
      updated_by: user?.id ?? null,
      fuel_used_manual: false,
      fuel_used_reason: null,
    }

    const { data, error } = await supabase
      .from('trips')
      .update(payload)
      .eq('id', editTrip.id)
      .select('id, fuel_used, fuel_left')
      .maybeSingle()

    setSaving(false)

    if (error) {
      toast.error(
        error.message.includes('закрыт')
          ? 'Период закрыт — редактирование недоступно'
          : error.message
      )
      console.error(error)
      return
    }
    if (!data) {
      toast.error('Нет прав на редактирование этой записи')
      return
    }

    toast.success(
      `Сохранено. Расход: ${
        data.fuel_used != null ? Number(data.fuel_used).toFixed(2) : '—'
      } л, остаток: ${data.fuel_left != null ? Number(data.fuel_left).toFixed(2) : '—'} л`
    )
    closeEdit()
    loadTrips()
  }

  const deleteTrip = async (t: { id: string; plate?: string; trip_date: string }) => {
    if (
      !window.confirm(
        `Удалить выезд ${t.plate ?? ''} от ${format(parseISO(t.trip_date), 'dd.MM.yyyy')}? Остатки следующих выездов будут пересчитаны.`
      )
    )
      return
    const { data, error } = await supabase.from('trips').delete().eq('id', t.id).select('id')
    if (error) {
      toast.error(error.message)
      return
    }
    if (!data?.length) {
      toast.error('Нет прав на удаление')
      return
    }
    toast.success('Выезд удалён')
    loadTrips()
  }

  useEffect(() => {
    if (profile) loadTrips()
  }, [loadTrips, profile])

  // Мягкое предупреждение: в текущем месяце уже есть выезды, а контрольная
  // точка не зафиксирована автоматически и не скорректирована вручную.
  useEffect(() => {
    if (!profile) return
    let cancelled = false
    supabase
      .rpc('get_unfixed_control_warnings', { p_month: `${currentMonth()}-01` })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) {
          console.warn('Не удалось проверить контрольные точки:', error)
          return
        }
        const result = data as unknown as ControlPointWarnings | null
        setControlWarnings(Array.isArray(result?.issues) ? result.issues : [])
      })
    return () => { cancelled = true }
  }, [profile])

  const totalPages = Math.ceil(totalCount / PAGE_SIZE)

  const resetSummaryFilter = () => {
    setVehicleId('')
    setVehicleText('')
    setUnitId('')
    setDateFrom('')
    setDateTo('')
    setNoOrder(false)
    setSearch('')
    setPage(0)
    if (paramsKey) setSearchParams({}, { replace: true })
  }

  const hasActiveFilter = Boolean(dateFrom || dateTo || vehicleId || unitId || noOrder)
  const activeUnitName = unitId ? units.find((u) => u.id === unitId)?.name : ''
  const formatFilterDate = (value: string) =>
    value ? format(parseISO(value), 'dd.MM.yyyy') : '…'

  const vehicleOptions: ComboOption[] = [
    { value: '', label: 'Все машины' },
    ...vehicles
      .filter((v) => !unitId || v.unit_id === unitId)
      .map((v) => ({
        value: v.id,
        label: v.plate,
        sublabel:
          [v.brand, units.find((u) => u.id === v.unit_id)?.name].filter(Boolean).join(' · ') ||
          undefined,
      })),
  ]

  return (
    <div className="space-y-4">
      <h2 className="page-title">Журнал выездов</h2>

      {controlWarnings.length > 0 && (
        <div className="card flex items-start gap-3 border border-amber-200 bg-amber-50 dark:border-[#6b5420] dark:bg-[#3a2a12]">
          <AlertTriangle className="text-amber-700 dark:text-[#ffdb92] shrink-0 mt-0.5" size={19} />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-amber-900 dark:text-[#ffe6b3]">Контрольная точка не зафиксирована</div>
            <p className="mt-1 text-xs text-amber-800 dark:text-[#ffdb92]">
              В {monthLabel(currentMonth())} уже есть выезды, но контрольная точка не зафиксирована и не скорректирована вручную:{' '}
              {controlWarnings.map((w) => w.current_unfixed && w.prev_unfixed
                ? `${w.plate} (текущий и прошлый месяц)`
                : w.prev_unfixed
                  ? `${w.plate} (прошлый месяц)`
                  : w.plate).join('; ')}. Предупреждение не блокирует работу.
            </p>
          </div>
        </div>
      )}

      {hasActiveFilter && (
        <div className="card flex flex-wrap items-center justify-between gap-2 border border-sky-200 bg-sky-50/80 dark:border-[#2f4a63] dark:bg-[#17283a]/80">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-sky-900 dark:text-sky-100">
            <Info size={16} className="shrink-0" />
            <span className="font-bold">Активный фильтр:</span>
            {(dateFrom || dateTo) && (
              <span className="rounded-full bg-white/75 px-2.5 py-0.5 text-[11px] font-semibold dark:bg-black/25">
                Период: {formatFilterDate(dateFrom)} — {formatFilterDate(dateTo)}
              </span>
            )}
            {vehicleId && (
              <span className="rounded-full bg-white/75 px-2.5 py-0.5 text-[11px] font-semibold dark:bg-black/25">
                Машина: {vehicleText || 'выбрана'}
              </span>
            )}
            {unitId && (
              <span className="rounded-full bg-white/75 px-2.5 py-0.5 text-[11px] font-semibold dark:bg-black/25">
                Подразделение: {activeUnitName || 'выбрано'}
              </span>
            )}
            {noOrder && (
              <span className="rounded-full bg-white/75 px-2.5 py-0.5 text-[11px] font-semibold dark:bg-black/25">
                Только без приказа
              </span>
            )}
          </div>
          <button type="button" className="stats-export-btn" onClick={resetSummaryFilter}>
            Сбросить фильтр
          </button>
        </div>
      )}

      <div className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-200">
            <Filter size={16} />
            Фильтры
          </div>
          <label
            className="inline-flex cursor-pointer select-none items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-200"
            title="Показать только выезды, для которых не применён приказ"
          >
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#8a1c2b] dark:accent-[#ffb4a8]"
              checked={noOrder}
              onChange={(e) => {
                setNoOrder(e.target.checked)
                setPage(0)
              }}
            />
            Только без приказа
          </label>
        </div>
        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${canFilterUnits ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
          {canFilterUnits && (
            <div>
              <label className="label">Подразделение</label>
              <select
                className="input"
                value={unitId}
                onChange={(e) => {
                  setUnitId(e.target.value)
                  setVehicleId('')
                  setVehicleText('')
                  setPage(0)
                }}
              >
                <option value="">Все подразделения</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="label">Машина</label>
            <SearchCombobox
              value={vehicleText}
              onChange={(text) => {
                setVehicleText(text)
                if (!text.trim() && vehicleId) {
                  setVehicleId('')
                  setPage(0)
                }
              }}
              onSelect={(o) => {
                if (o.value === '') {
                  setVehicleText('')
                  setVehicleId('')
                } else {
                  setVehicleText(o.label)
                  setVehicleId(o.value)
                }
                setPage(0)
              }}
              options={vehicleOptions}
              placeholder="Все машины"
              ariaLabel="Фильтр по машине"
              emptyText="Машина не найдена"
              clearable
            />
          </div>
          <div>
            <label className="label">С даты</label>
            <input
              type="date"
              className="input"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value)
                setPage(0)
              }}
            />
          </div>
          <div>
            <label className="label">По дату</label>
            <input
              type="date"
              className="input"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value)
                setPage(0)
              }}
            />
          </div>
          <div>
            <label className="label">Поиск</label>
            <div className="relative">
              <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                className="input pl-10"
                placeholder="Характер выезда..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(0)
                }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="card p-0 overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-12">
            <div className="w-10 h-10 border-4 border-primary-200 border-t-primary-700 rounded-full animate-spin" />
          </div>
        ) : trips.length === 0 ? (
          <div className="text-center py-12 text-gray-500">Нет записей по выбранным фильтрам</div>
        ) : (
          <>
            {/* МОБИЛЬНЫЕ КАРТОЧКИ */}
            <div className="md:hidden divide-y divide-gray-200 dark:divide-gray-700">
              {trips.map((t, i) => {
                const kind = tripKind(t.work_description)
                const leftNeg = Number(t.fuel_left ?? 0) < 0
                return (
                  <div
                    key={t.id}
                    className="row-animate p-4 space-y-3"
                    style={{ animationDelay: `${i * 30}ms` }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-lg">{t.plate}</span>
                        <span className={`badge ${kind.cls}`}>{kind.label}</span>
                      </div>
                      <span className="text-sm font-semibold text-gray-500 tabular-nums">
                        {format(parseISO(t.trip_date), 'dd.MM.yyyy')}
                      </span>
                      <div className="flex gap-1">
                        {canEditTrip(t) && (
                          <button
                            onClick={() => openEdit(t)}
                            aria-label="Редактировать"
                            className="w-10 h-10 grid place-items-center rounded-xl bg-gray-100 text-gray-700"
                          >
                            <Pencil size={18} />
                          </button>
                        )}
                        {canEditTrip(t) && (
                          <button
                            onClick={() => deleteTrip(t)}
                            aria-label="Удалить выезд"
                            className="w-10 h-10 grid place-items-center rounded-xl bg-primary-50 text-primary-600"
                          >
                            <Trash2 size={18} />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-[15px] text-gray-700 leading-snug">{t.work_description}</p>
                    <div className="grid grid-cols-3 gap-2">
                      <Stat label="Пройдено, км" value={String(t.distance)} />
                      <Stat
                        label="Расход, л"
                        value={t.fuel_used != null ? Number(t.fuel_used).toFixed(2) : '—'}
                        tone="red"
                      />
                      <Stat
                        label="Остаток, л"
                        value={t.fuel_left != null ? Number(t.fuel_left).toFixed(2) : '—'}
                        tone={leftNeg ? 'red' : 'dark'}
                      />
                    </div>
                    {t.fuel_filled > 0 && (
                      <div className="inline-flex rounded-full bg-sky-50 text-sky-700 text-sm font-bold px-3 py-1">
                        Заправлено +{Number(t.fuel_filled).toFixed(3)} л
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            {/* ДЕСКТОПНАЯ ТАБЛИЦА */}
            <div className="hidden md:block overflow-x-auto">
              <table className="table-bordered table-hoverable w-full text-sm">
                <thead className="bg-gray-100 dark:bg-[#2a2421]">
                  <tr>
                    <th className="text-center">Дата</th>
                    <th className="text-center">Машина</th>
                    <th className="text-center">Характер</th>
                    <th className="text-left">Описание</th>
                    <th className="text-center">Км</th>
                    <th className="text-center">Спидометр</th>
                    <th className="text-center">Расход</th>
                    <th className="text-center">Остаток</th>
                    <th className="text-center">Заправлено</th>
                    <th className="text-center">Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {trips.map((t, i) => {
                    const kind = tripKind(t.work_description)
                    const zebra = i % 2 === 1 ? 'zebra-row' : ''
                    const leftNeg = Number(t.fuel_left ?? 0) < 0
                    return (
                      <tr
                        key={t.id}
                        className={`row-animate ${zebra}`}
                        style={{ animationDelay: `${i * 30}ms` }}
                      >
                        <td className="text-center tabular-nums">
                          {format(parseISO(t.trip_date), 'dd.MM.yyyy')}
                        </td>
                        <td className="text-center font-semibold">{t.plate}</td>
                        <td className="text-center">
                          <span className={`badge ${kind.cls}`}>{kind.label}</span>
                        </td>
                        <td className="text-left max-w-[420px] 2xl:max-w-[560px] truncate" title={t.work_description}>
                          {t.work_description}
                        </td>
                        <td className="text-center tabular-nums font-semibold">
                          {t.distance ? t.distance : '—'}
                        </td>
                        <td className="text-center tabular-nums">
                          {t.odometer ? Number(t.odometer).toFixed(0) : '—'}
                        </td>
                        <td className="text-center tabular-nums value-used">
                          {t.fuel_used != null ? Number(t.fuel_used).toFixed(2) : '—'}
                        </td>
                        <td className={`text-center tabular-nums font-bold ${leftNeg ? 'value-left-negative' : 'value-left-positive'}`}>
                          {t.fuel_left != null ? Number(t.fuel_left).toFixed(2) : '—'}
                        </td>
                        <td className="text-center tabular-nums value-filled">
                          {t.fuel_filled > 0 ? Number(t.fuel_filled).toFixed(3) : '—'}
                        </td>
                        <td className="text-center">
                          <div className="flex justify-center gap-1">
                            {canEditTrip(t) && (
                              <button
                                className="p-2 rounded-lg hover:bg-gray-100 text-gray-600"
                                onClick={() => openEdit(t)}
                                title="Редактировать"
                              >
                                <Pencil size={16} />
                              </button>
                            )}
                            {canEditTrip(t) && (
                              <button
                                className="p-2 rounded-lg hover:bg-primary-50 text-primary-600"
                                onClick={() => deleteTrip(t)}
                                title="Удалить выезд"
                              >
                                <Trash2 size={16} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t-2 border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-[#2a2421]">
            <span className="text-sm text-gray-600 tabular-nums">
              {totalCount} записей · стр. {page + 1} из {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                className="btn-secondary py-2 px-3 min-h-0"
                disabled={page === 0}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                className="btn-secondary py-2 px-3 min-h-0"
                disabled={page >= totalPages - 1}
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        )}
      </div>

      {editTrip && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg sm:rounded-xl rounded-t-xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-4 py-3 border-b sticky top-0 bg-white z-10">
              <div>
                <h3 className="font-semibold text-lg">Редактирование выезда</h3>
                <p className="text-sm text-gray-500">
                  {editTrip.plate} · {format(parseISO(editTrip.trip_date), 'dd.MM.yyyy')}
                </p>
              </div>
              <button className="p-2 rounded-lg hover:bg-gray-100" onClick={closeEdit} aria-label="Закрыть">
                <X size={20} />
              </button>
            </div>
            <form onSubmit={saveEdit} className="p-4 space-y-4">
              <div>
                <label className="label">Дата *</label>
                <input type="date" className="input" value={eDate} onChange={(e) => setEDate(e.target.value)} required />
              </div>

              {/* НОВЫЙ БЛОК: Превью расчёта и предупреждения */}
              {prevFuelLeft !== null && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 space-y-2 dark:bg-[#12283a] dark:border-[#1f4d6b]">
                  <div className="flex items-center gap-2 text-sm font-semibold text-blue-800 dark:text-[#bfdbfe]">
                    <Info size={16} />
                    Прогноз после сохранения
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <div className="text-xs text-blue-600 dark:text-[#93c5fd]">Предыдущий остаток</div>
                      <div className="font-bold tabular-nums">{prevFuelLeft.toFixed(2)} л</div>
                    </div>
                    <div>
                      <div className="text-xs text-blue-600 dark:text-[#93c5fd]">Заправлено</div>
                      <div className="font-bold tabular-nums">+{(parseFloat(eFilled) || 0).toFixed(3)} л</div>
                    </div>
                    <div>
                      <div className="text-xs text-blue-600 dark:text-[#93c5fd]">Расход (расчётный)</div>
                      <div className="font-bold tabular-nums text-red-700">
                        −{previewUsed !== null ? previewUsed.toFixed(2) : '—'} л
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-blue-600 dark:text-[#93c5fd]">Итоговый остаток</div>
                      <div className={`font-bold tabular-nums ${
                        previewLeft !== null && previewLeft < 0
                          ? 'text-red-700'
                          : previewLeft !== null && tankCapacity !== null && previewLeft > tankCapacity
                          ? 'text-amber-700'
                          : 'text-green-700'
                      }`}>
                        {previewLeft !== null ? previewLeft.toFixed(2) : '—'} л
                      </div>
                    </div>
                  </div>

                  {/* Предупреждения */}
                  {previewLeft !== null && previewLeft < 0 && (
                    <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded p-2 text-xs text-red-800 dark:bg-[#3a1515] dark:border-[#7f1d1d] dark:text-[#fecaca]">
                      <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">Отрицательный остаток</div>
                        <div>Проверьте введённые данные — возможно, ошибка в пробеге, минутах или заправке.</div>
                      </div>
                    </div>
                  )}
                  {previewLeft !== null && tankCapacity !== null && previewLeft > tankCapacity && (
                    <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded p-2 text-xs text-amber-800 dark:bg-[#3a2a12] dark:border-[#6b5420] dark:text-[#ffdb92]">
                      <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">Превышение ёмкости бака</div>
                        <div>Остаток ({previewLeft.toFixed(2)} л) больше ёмкости бака ({tankCapacity} л).</div>
                      </div>
                    </div>
                  )}
                  {tankCapacity !== null && (
                    <div className="text-xs text-blue-600 dark:text-[#93c5fd]">
                      Ёмкость бака: {tankCapacity} л
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="label">Характер выезда *</label>
                <div className="flex flex-wrap gap-2 mb-2">
                  {WORK_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setEWork(p)}
                      className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
                        eWork === p || eWork.startsWith(p + ':')
                          ? 'bg-primary-700 text-white'
                          : 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <input
                  className="input"
                  value={eWork}
                  onChange={(e) => setEWork(e.target.value)}
                  placeholder="Смена караула / пожар / …"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">С насосом, мин</label>
                  <input type="number" min="0" step="0.001" className="input" value={ePump} onChange={(e) => setEPump(e.target.value)} />
                </div>
                <div>
                  <label className="label">Без насоса, мин</label>
                  <input type="number" min="0" step="0.001" className="input" value={eNoPump} onChange={(e) => setENoPump(e.target.value)} />
                </div>
                <div>
                  <label className="label">Смена караула, мин</label>
                  <input type="number" min="0" step="0.001" className="input" value={eShift} onChange={(e) => setEShift(e.target.value)} />
                </div>
                <div>
                  <label className="label">Город, км</label>
                  <input type="number" min="0" step="0.001" className="input" value={eCityKm} onChange={(e) => setECityKm(e.target.value)} />
                </div>
                <div>
                  <label className="label">Загород, км</label>
                  <input type="number" min="0" step="0.001" className="input" value={eHighwayKm} onChange={(e) => setEHighwayKm(e.target.value)} />
                </div>
                <div>
                  <label className="label">Спидометр *</label>
                  <input type="number" min="0" step="0.001" className="input" value={eOdometer} onChange={(e) => setEOdometer(e.target.value)} required />
                </div>
                <div>
                  <label className="label">Заправлено, л</label>
                  <input type="number" min="0" step="0.001" className="input" value={eFilled} onChange={(e) => setEFilled(e.target.value)} />
                </div>
              </div>
              <p className="text-xs text-gray-500">
                Расход и остаток пересчитаются автоматически по нормам после сохранения.
              </p>
              <div className="flex gap-3 pt-1">
                <button type="submit" className="btn-primary flex-1" disabled={saving}>
                  <Save size={18} />
                  {saving ? 'Сохранение...' : 'Сохранить'}
                </button>
                <button type="button" className="btn-secondary" onClick={closeEdit}>
                  Отмена
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'red' | 'dark' }) {
  const c =
    tone === 'red'
      ? 'bg-primary-50 text-primary-700'
      : tone === 'dark'
        ? 'bg-[#8a1c2b] text-white'
        : 'bg-gray-100 text-gray-800'
  return (
    <div className={`rounded-xl px-2 py-2.5 text-center ${c}`}>
      <div className="text-xl font-extrabold leading-none tabular-nums">{value}</div>
      <div className="text-[10px] font-semibold uppercase tracking-wide opacity-70 mt-1.5">{label}</div>
    </div>
  )
}
