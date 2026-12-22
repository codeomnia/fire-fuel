import { useState, useEffect, useMemo, FormEvent } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import type { Vehicle, Unit } from '@/types/database'
import toast from 'react-hot-toast'
import { Plus, Pencil, X, Trash2, Save } from 'lucide-react'
import SearchCombobox, { type ComboOption } from '@/components/SearchCombobox'
import { normalizePlate } from '@/lib/vehicleCard'

export default function VehiclesPage() {
  const { isAdmin, isChief, isUPOChief, profile, accessibleUnitIds } = useAuth()
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [units, setUnits] = useState<Unit[]>([])
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Vehicle | null>(null)
  const [saving, setSaving] = useState(false)

  const [unitId, setUnitId] = useState('')
  const [brand, setBrand] = useState('')
  const [vehicleType, setVehicleType] = useState('')
  const [plate, setPlate] = useState('')
  const [fuelType, setFuelType] = useState('ДТ')
  const [shiftMinutes, setShiftMinutes] = useState('')
  const [tankCapacity, setTankCapacity] = useState('')
  const [initialFuel, setInitialFuel] = useState('')
  const [isActive, setIsActive] = useState(true)

  // Сезонные нормы
  const [cityNormWinter, setCityNormWinter] = useState('')
  const [cityNormSummer, setCityNormSummer] = useState('')
  const [highwayNormWinter, setHighwayNormWinter] = useState('')
  const [highwayNormSummer, setHighwayNormSummer] = useState('')
  
  // Нормы без сезонности
  const [pumpNorm, setPumpNorm] = useState('')
  const [noPumpNorm, setNoPumpNorm] = useState('')
  const [shiftNorm, setShiftNorm] = useState('')
  
  const [loadingNorms, setLoadingNorms] = useState(false)
  const [filterUnitId, setFilterUnitId] = useState('')

  const canEdit = isAdmin || isChief || isUPOChief

  const loadData = async () => {
    setLoading(true)
    let vQuery = supabase.from('vehicles').select('*, unit:units(*)').order('plate')
    if (!isAdmin && !isUPOChief && accessibleUnitIds.length > 0) vQuery = vQuery.in('unit_id', accessibleUnitIds)
    const [vRes, uRes] = await Promise.all([
      vQuery,
      supabase.from('units').select('*').eq('is_active', true).order('name'),
    ])
    if (vRes.error) toast.error('Ошибка загрузки техники')
    else setVehicles((vRes.data as Vehicle[]) || [])
    if (uRes.data) setUnits(uRes.data as Unit[])
    setLoading(false)
  }

  useEffect(() => { if (profile) loadData() }, [profile, isAdmin, isUPOChief])

  const openCreate = () => {
    setEditing(null)
    setUnitId(accessibleUnitIds[0] || profile?.unit_id || units[0]?.id || '')
    setBrand(''); setVehicleType(''); setPlate('')
    setFuelType('ДТ'); setShiftMinutes(''); setTankCapacity(''); setInitialFuel('0'); setIsActive(true)
    setCityNormWinter(''); setCityNormSummer('')
    setHighwayNormWinter(''); setHighwayNormSummer('')
    setPumpNorm(''); setNoPumpNorm(''); setShiftNorm('')
    setModalOpen(true)
  }

  const openEdit = async (v: Vehicle) => {
    setEditing(v)
    setUnitId(v.unit_id); setBrand(v.brand); setVehicleType(v.vehicle_type); setPlate(v.plate)
    setFuelType(v.fuel_type)
    setShiftMinutes(v.shift_minutes != null ? String(v.shift_minutes) : '')
    setTankCapacity(v.tank_capacity != null ? String(v.tank_capacity) : '')
    setInitialFuel(v.initial_fuel != null ? String(v.initial_fuel) : '0')
    setIsActive(v.is_active)
    setModalOpen(true)

    if (isAdmin) {
      setLoadingNorms(true)
      const ordersRes = await supabase
        .from('fuel_orders')
        .select('id, season')
        .like('order_number', '2026-%')
      const orders = (ordersRes.data as { id: string; season: string }[]) || []
      const orderIds = orders.map((o) => o.id)

      if (orderIds.length > 0) {
        const { data } = await supabase
          .from('fuel_norms')
          .select('work_type, norm, order_id')
          .eq('vehicle_id', v.id)
          .in('order_id', orderIds)
        const norms = (data as { work_type: string; norm: number; order_id: string }[]) || []
        const seasonOrder = (season: string) => orders.find((o) => o.season === season)?.id
        const inOrder = (workType: string, orderId?: string) =>
          norms.find((n) => n.work_type === workType && n.order_id === orderId)?.norm

        setCityNormWinter(String(inOrder('city', seasonOrder('winter')) ?? ''))
        setCityNormSummer(String(inOrder('city', seasonOrder('summer')) ?? ''))
        setHighwayNormWinter(String(inOrder('highway', seasonOrder('winter')) ?? ''))
        setHighwayNormSummer(String(inOrder('highway', seasonOrder('summer')) ?? ''))
        setPumpNorm(String(inOrder('pump', orderIds[0]) ?? ''))
        setNoPumpNorm(String(inOrder('no_pump', orderIds[0]) ?? ''))
        setShiftNorm(String(inOrder('shift', orderIds[0]) ?? ''))
      }
      setLoadingNorms(false)
    }
  }

  const [q, setQ] = useState('')
  const shown = vehicles
    .filter((v) => !filterUnitId || v.unit_id === filterUnitId)
    .filter((v) => {
      const needle = normalizePlate(q)
      if (!needle) return true
      const hay = normalizePlate(`${v.plate} ${v.brand} ${v.vehicle_type} ${v.unit?.name ?? ''}`)
      return hay.includes(needle)
    })

  const vehicleOptions = useMemo<ComboOption[]>(
    () =>
      vehicles
        .filter((v) => !filterUnitId || v.unit_id === filterUnitId)
        .map((v) => ({
          value: v.id,
          label: v.plate,
          sublabel: [v.brand, v.unit?.name].filter(Boolean).join(' · ') || undefined,
        })),
    [vehicles, filterUnitId]
  )

  const deleteVehicle = async (v: Vehicle) => {
    if (!window.confirm(`Удалить технику ${v.plate}? Действие необратимо.`)) return
    const { data, error } = await supabase.from('vehicles').delete().eq('id', v.id).select('id')
    if (error) {
      toast.error(error.code === '23503' ? 'У машины есть выезды, удалить нельзя. Переведите её в статус «Списана».' : error.message)
      return
    }
    if (!data?.length) { toast.error('Нет прав на удаление'); return }
    toast.success('Техника удалена')
    loadData()
  }

  const savePersonalNorms = async (vehicleId: string) => {
    const ordersRes = await supabase
      .from('fuel_orders')
      .select('id, season')
      .like('order_number', '2026-%')
    const orders = (ordersRes.data as { id: string; season: string }[]) || []
    if (orders.length === 0) {
      toast.error('Не найдены приказы 2026 года с нормами')
      return
    }

    const prepared = orders.flatMap((o) => {
      const list = [
        { order_id: o.id, vehicle_id: vehicleId, work_type: 'city',
          norm: parseFloat(o.season === 'winter' ? cityNormWinter : cityNormSummer), unit: 'л/100км' },
        { order_id: o.id, vehicle_id: vehicleId, work_type: 'highway',
          norm: parseFloat(o.season === 'winter' ? highwayNormWinter : highwayNormSummer), unit: 'л/100км' },
      ]
      for (const [wt, val] of [['pump', pumpNorm], ['no_pump', noPumpNorm], ['shift', shiftNorm]] as const) {
        const num = parseFloat(val)
        if (!isNaN(num) && num > 0) list.push({ order_id: o.id, vehicle_id: vehicleId, work_type: wt, norm: num, unit: 'л/мин' })
      }
      return list
    }).filter((r) => !isNaN(r.norm) && r.norm > 0)

    await supabase.from('fuel_norms').delete().eq('vehicle_id', vehicleId).is('order_id', null)

    if (prepared.length > 0) {
      const { error } = await supabase
        .from('fuel_norms')
        .upsert(prepared, { onConflict: 'order_id,vehicle_id,work_type' })
      if (error) {
        toast.error('Ошибка сохранения норм: ' + error.message)
        return
      }
    }
  }

  const recalculateTrips = async (vehicleId: string): Promise<boolean> => {
    const now = new Date()
    const currentMonthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`

    const { error } = await supabase.rpc('recalculate_trips_for_vehicle', {
      p_vehicle_id: vehicleId,
      p_from_date: currentMonthStart,
    })

    if (error) {
      console.error('Ошибка пересчёта выездов:', error)
      return false
    }
    return true
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!unitId || !brand.trim() || !plate.trim()) {
      toast.error('Заполните обязательные поля'); return
    }
    setSaving(true)
    const payload = {
      unit_id: unitId, brand: brand.trim(), vehicle_type: vehicleType.trim(),
      plate: plate.trim().toUpperCase(), fuel_type: fuelType.trim(),
      shift_minutes: shiftMinutes ? parseInt(shiftMinutes, 10) : null,
      tank_capacity: tankCapacity ? parseFloat(tankCapacity) : null,
      initial_fuel: initialFuel ? parseFloat(initialFuel) : 0,
      is_active: isActive,
    }
    let error
    if (editing) {
      const { error: e1 } = await supabase.from('vehicles').update(payload).eq('id', editing.id)
      error = e1
      if (!error && isAdmin) {
        await savePersonalNorms(editing.id)
        const recalcOk = await recalculateTrips(editing.id)
        if (recalcOk) {
          toast.success('Машина обновлена, выезды пересчитаны по новым нормам')
        } else {
          toast.success('Машина обновлена, но пересчёт выездов не удался')
        }
      } else if (!error) {
        toast.success('Машина обновлена')
      }
    } else {
      const { data: inserted, error: e1 } = await supabase.from('vehicles').insert(payload).select('id').single()
      error = e1
      if (!error && isAdmin && inserted) {
        await savePersonalNorms(inserted.id)
      }
      if (!error) toast.success('Машина добавлена')
    }
    setSaving(false)
    if (error) {
      toast.error(error.message.includes('unique') ? 'Госномер уже существует' : error.message)
      return
    }
    setModalOpen(false); loadData()
  }

  if (loading) return (
    <div className="flex justify-center py-12">
      <div className="w-10 h-10 border-4 border-primary-200 border-t-primary-700 rounded-full animate-spin" />
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="page-title">Справочник техники</h2>
        <div className="flex flex-wrap gap-2">
          {isAdmin && (
            <button
              className="btn-secondary min-h-[40px] px-3 text-sm font-semibold text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-900/20"
              onClick={async () => {
                if (!window.confirm(
                  'Пересчитать расход и остатки для ВСЕХ выездов по актуальным нормам?\n\n' +
                  '• Будут использованы сезонные нормы (зима/лето) из приказов 2026 года\n' +
                  '• Город — по городскому циклу, загород — по загородному\n' +
                  '• Операция необратима (старые значения будут перезаписаны)\n\n' +
                  'Продолжить?'
                )) return
                
                const btn = (document.getElementById('recalc-btn') as HTMLButtonElement)
                if (btn) {
                  btn.disabled = true
                  btn.innerHTML = '<span class="w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin inline-block mr-2"></span>Пересчёт...'
                }
                
                try {
                  const { data, error } = await supabase.rpc('recalculate_all_trips')
                  if (error) throw error
                  
                  const stats = Array.isArray(data) ? data[0] : data
                  toast.success(
                    `✅ Пересчёт завершён: ${stats?.vehicles_count ?? 0} машин, ${stats?.trips_count ?? 0} выездов`,
                    { duration: 5000 }
                  )
                  loadData()
                } catch (err: any) {
                  toast.error('Ошибка пересчёта: ' + (err.message || String(err)))
                } finally {
                  if (btn) {
                    btn.disabled = false
                    btn.innerHTML = '🔄 Пересчитать все выезды'
                  }
                }
              }}
              id="recalc-btn"
              title="Пересчитать расход и остатки по актуальным нормам для всех машин"
            >
              🔄 Пересчитать все выезды
            </button>
          )}
          {canEdit && (
            <button className="btn-primary" onClick={openCreate}><Plus size={20} /> Добавить</button>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <SearchCombobox
          wrapperClassName="flex-1 sm:max-w-2xl"
          value={q}
          onChange={setQ}
          onSelect={(o) => setQ(o.label)}
          options={vehicleOptions}
          placeholder="Поиск: номер, марка, подразделение"
          ariaLabel="Поиск по технике"
          emptyText="Ничего не найдено"
          clearable
        />
        {(isAdmin || isUPOChief) && (
          <select
            className="input sm:max-w-xs"
            value={filterUnitId}
            onChange={(e) => setFilterUnitId(e.target.value)}
          >
            <option value="">Все подразделения</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
        )}
      </div>
      <div className="text-sm font-semibold text-gray-500 px-1">Найдено: {shown.length} из {vehicles.length}</div>
      <div className="card p-0 overflow-hidden">
        {vehicles.length === 0 ? (
          <div className="text-center py-12 text-gray-500">Нет техники</div>
        ) : (
          <>
          <div className="md:hidden divide-y divide-gray-100">
            {shown.map((v) => (
              <div key={v.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-extrabold text-xl leading-tight">{v.plate}</div>
                    <div className="text-sm text-gray-600">{v.brand}</div>
                    {v.vehicle_type && <div className="text-xs text-gray-400">{v.vehicle_type}</div>}
                  </div>
                  <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${v.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                    {v.is_active ? 'Активна' : 'Списана'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 text-sm font-semibold">
                  <span className={`rounded-lg px-3 py-1 ${/ДТ/i.test(v.fuel_type) ? 'bg-amber-50 text-amber-700' : 'bg-sky-50 text-sky-700'}`}>{v.fuel_type}</span>
                  <span className="rounded-lg px-3 py-1 bg-gray-100 text-gray-500 truncate max-w-full">{v.unit?.name || '—'}</span>
                  {v.shift_minutes != null && (
                    <span className="rounded-lg px-3 py-1 bg-violet-50 text-violet-700">смена {v.shift_minutes} мин</span>
                  )}
                  {v.tank_capacity ? (
                    <span className="rounded-lg px-3 py-1 bg-gray-100 text-gray-700">бак {v.tank_capacity} л</span>
                  ) : (
                    <span className="rounded-lg px-3 py-1 bg-amber-50 text-amber-700">нет ёмкости</span>
                  )}
                </div>
                {canEdit && (
                  <div className="flex gap-2">
                    <button className="btn-secondary flex-1 min-h-[44px] py-2" onClick={() => openEdit(v)}>
                      <Pencil size={16} /> Редактировать
                    </button>
                    {isAdmin && (
                      <button className="btn-secondary min-h-[44px] py-2 px-4 text-primary-600" onClick={() => deleteVehicle(v)} aria-label="Удалить">
                        <Trash2 size={18} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="table-bordered table-hoverable w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Госномер</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Марка / тип</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Подразделение</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Топливо</th>
                  <th className="text-center px-4 py-3 font-medium text-gray-600">Смена, мин</th>
                  <th className="text-center px-4 py-3 font-medium text-gray-600">Статус</th>
                  {canEdit && <th className="text-right px-4 py-3 font-medium text-gray-600">Действия</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map((v) => (
                  <tr key={v.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium whitespace-nowrap">{v.plate}</td>
                    <td className="px-4 py-3"><div>{v.brand}</div>{v.vehicle_type && <div className="text-gray-500 text-xs">{v.vehicle_type}</div>}</td>
                    <td className="px-4 py-3">{v.unit?.name || '—'}</td>
                    <td className="px-4 py-3">{v.fuel_type}</td>
                    <td className="px-4 py-3 text-center tabular-nums">{v.shift_minutes ?? '—'}</td>
                    <td className="px-4 py-3 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${
                        v.is_active ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>{v.is_active ? 'Активна' : 'Списана'}</span>
                    </td>
                    {canEdit && (
                      <td className="px-4 py-3 text-right">
                        <button className="p-2 rounded-lg hover:bg-gray-100 text-gray-600" onClick={() => openEdit(v)} title="Редактировать">
                          <Pencil size={16} />
                        </button>
                        {isAdmin && (
                          <button className="p-2 rounded-lg hover:bg-primary-50 text-primary-600" onClick={() => deleteVehicle(v)} title="Удалить">
                            <Trash2 size={16} />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-2xl sm:rounded-xl rounded-t-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-4 py-3 border-b sticky top-0 bg-white">
              <h3 className="font-semibold text-lg">{editing ? 'Редактировать машину' : 'Новая машина'}</h3>
              <button className="p-2 rounded-lg hover:bg-gray-100" onClick={() => setModalOpen(false)}><X size={20} /></button>
            </div>
            <form onSubmit={handleSubmit} className="p-4 space-y-4">
              <div>
                <label className="label">Подразделение *</label>
                <select className="input" value={unitId} onChange={(e) => setUnitId(e.target.value)} required disabled={!isAdmin}>
                  <option value="">— выберите —</option>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className="label">Марка *</label><input className="input" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="DONGFENG DFL 1140 B2" required /></div>
                <div><label className="label">Тип</label><input className="input" value={vehicleType} onChange={(e) => setVehicleType(e.target.value)} placeholder="АЦ-40-5.0(DF)" /></div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className="label">Госномер *</label><input className="input" value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="МВД 407" required /></div>
                <div><label className="label">Вид топлива *</label><input className="input" value={fuelType} onChange={(e) => setFuelType(e.target.value)} placeholder="ДТ" required /></div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="label">Смена караула, мин</label>
                  <input type="number" min="0" step="1" className="input"
                    value={shiftMinutes} onChange={(e) => setShiftMinutes(e.target.value)}
                    placeholder="3 / 5 / 7" />
                </div>
                <div>
                  <label className="label">Ёмкость бака, л</label>
                  <input type="number" min="0" step="0.001" className="input"
                    value={tankCapacity} onChange={(e) => setTankCapacity(e.target.value)}
                    placeholder="например, 300" />
                </div>
                <div>
                  <label className="label">Начальный остаток, л</label>
                  <input type="number" min="0" step="0.001" className="input"
                    value={initialFuel} onChange={(e) => setInitialFuel(e.target.value)}
                    placeholder="0" />
                </div>
              </div>

              {isAdmin && (
                <div className="border-t border-gray-200 pt-4 dark:border-[#332c29]">
                  <div className="text-sm font-semibold text-gray-700 dark:text-[#f1e9e5] mb-1">
                    Нормы приказа 2026 года
                    <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-600 dark:bg-[#2b2521] dark:text-[#b3a49e]">город / загород, зима / лето</span>
                    {loadingNorms && <span className="ml-2 text-xs text-gray-500">загрузка...</span>}
                  </div>
                  <p className="text-[11px] text-gray-500 mb-3">
                    Значения читаются и сохраняются прямо в приказы 2026 года (зима/лето) — это единый источник для расчёта.
                    Меняйте их только при подтверждённом отличии машины от официального «Расчёта норм ГСМ на 2026 год».
                    <br />
                    <span className="text-blue-600 dark:text-blue-400 font-semibold">При сохранении все выезды с начала месяца будут пересчитаны.</span>
                  </p>
                  
                  <div className="mb-4">
                    <div className="text-xs font-bold text-gray-600 dark:text-[#b3a49e] mb-2 uppercase">Городской цикл (л/100км)</div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="label">❄️ Зима</label>
                        <input type="number" min="0" step="0.0001" className="input"
                          value={cityNormWinter} onChange={(e) => setCityNormWinter(e.target.value)}
                          placeholder="например, 47.72" />
                      </div>
                      <div>
                        <label className="label">☀️ Лето</label>
                        <input type="number" min="0" step="0.0001" className="input"
                          value={cityNormSummer} onChange={(e) => setCityNormSummer(e.target.value)}
                          placeholder="например, 44.82" />
                      </div>
                    </div>
                  </div>

                  <div className="mb-4">
                    <div className="text-xs font-bold text-gray-600 dark:text-[#b3a49e] mb-2 uppercase">Загородный цикл (л/100км)</div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="label">❄️ Зима</label>
                        <input type="number" min="0" step="0.0001" className="input"
                          value={highwayNormWinter} onChange={(e) => setHighwayNormWinter(e.target.value)}
                          placeholder="например, 45.65" />
                      </div>
                      <div>
                        <label className="label">☀️ Лето</label>
                        <input type="number" min="0" step="0.0001" className="input"
                          value={highwayNormSummer} onChange={(e) => setHighwayNormSummer(e.target.value)}
                          placeholder="например, 42.74" />
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-bold text-gray-600 dark:text-[#b3a49e] mb-2 uppercase">Работа двигателя (л/мин)</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="label">С насосом</label>
                        <input type="number" min="0" step="0.0001" className="input"
                          value={pumpNorm} onChange={(e) => setPumpNorm(e.target.value)}
                          placeholder="например, 0.33" />
                      </div>
                      <div>
                        <label className="label">Без насоса</label>
                        <input type="number" min="0" step="0.0001" className="input"
                          value={noPumpNorm} onChange={(e) => setNoPumpNorm(e.target.value)}
                          placeholder="например, 0.15" />
                      </div>
                      <div>
                        <label className="label">Смена караула</label>
                        <input type="number" min="0" step="0.0001" className="input"
                          value={shiftNorm} onChange={(e) => setShiftNorm(e.target.value)}
                          placeholder="например, 0.15" />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="w-5 h-5 rounded border-gray-300 text-primary-600 focus:ring-primary-500" />
                <span className="text-sm font-medium">Активна (не списана)</span>
              </label>
              <div className="flex gap-3 pt-2">
                <button type="submit" className="btn-primary flex-1" disabled={saving}>
                  <Save size={18} /> {saving ? 'Сохранение...' : 'Сохранить'}
                </button>
                <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>Отмена</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
