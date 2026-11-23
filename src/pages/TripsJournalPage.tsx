import { useState, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import type { Trip, Vehicle } from '@/types/database'
import toast from 'react-hot-toast'
import { format, parseISO } from 'date-fns'
import { Search, ChevronLeft, ChevronRight, Filter } from 'lucide-react'

const PAGE_SIZE = 20

export default function TripsJournalPage() {
  const { profile, isAdmin } = useAuth()
  const [trips, setTrips] = useState<Trip[]>([])
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [loading, setLoading] = useState(true)
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(0)

  const [vehicleId, setVehicleId] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [search, setSearch] = useState('')

  useEffect(() => {
    async function loadVehicles() {
      let query = supabase
        .from('vehicles')
        .select('id, plate, brand, vehicle_type, unit_id')
        .eq('is_active', true)
        .order('plate')

      if (!isAdmin && profile?.unit_id) {
        query = query.eq('unit_id', profile.unit_id)
      }

      const { data } = await query
      setVehicles((data as Vehicle[]) || [])
    }
    if (profile) loadVehicles()
  }, [profile, isAdmin])

  const loadTrips = useCallback(async () => {
    setLoading(true)

    let query = supabase
      .from('v_trips_detailed')
      .select('*', { count: 'exact' })
      .order('trip_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)

    if (!isAdmin && profile?.unit_id) {
      query = query.eq('unit_id', profile.unit_id)
    }

    if (vehicleId) query = query.eq('vehicle_id', vehicleId)
    if (dateFrom) query = query.gte('trip_date', dateFrom)
    if (dateTo) query = query.lte('trip_date', dateTo)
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
  }, [page, vehicleId, dateFrom, dateTo, search, profile, isAdmin])

  useEffect(() => {
    if (profile) loadTrips()
  }, [loadTrips, profile])

  const totalPages = Math.ceil(totalCount / PAGE_SIZE)

  return (
    <div className="space-y-4">
      <h2 className="page-title">Журнал выездов</h2>

      <div className="card space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
          <Filter size={16} />
          Фильтры
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="label">Машина</label>
            <select
              className="input"
              value={vehicleId}
              onChange={(e) => {
                setVehicleId(e.target.value)
                setPage(0)
              }}
            >
              <option value="">Все</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plate}
                </option>
              ))}
            </select>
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
              <Search
                size={18}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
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
          <div className="text-center py-12 text-gray-500">
            Нет записей по выбранным фильтрам
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Дата</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Машина</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Характер</th>
                  <th className="text-right px-4 py-3 font-medium text-gray-600">Км</th>
                  <th className="text-right px-4 py-3 font-medium text-gray-600">Расход</th>
                  <th className="text-right px-4 py-3 font-medium text-gray-600">Остаток</th>
                  <th className="text-right px-4 py-3 font-medium text-gray-600">Заправлено</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {trips.map((t) => (
                  <tr key={t.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 whitespace-nowrap">
                      {format(parseISO(t.trip_date), 'dd.MM.yyyy')}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-medium">
                      {t.plate}
                    </td>
                    <td className="px-4 py-3 max-w-[200px] truncate" title={t.work_description}>
                      {t.work_description}
                    </td>
                    <td className="px-4 py-3 text-right">{t.distance}</td>
                    <td className="px-4 py-3 text-right">
                      {t.fuel_used != null ? Number(t.fuel_used).toFixed(1) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-medium">
                      {t.fuel_left != null ? Number(t.fuel_left).toFixed(1) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {t.fuel_filled > 0 ? Number(t.fuel_filled).toFixed(1) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-200 bg-gray-50">
            <span className="text-sm text-gray-600">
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
    </div>
  )
}
