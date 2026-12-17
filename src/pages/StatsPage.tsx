import { useEffect, useState, useRef } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { Fuel, Droplets, Gauge, Truck, TrendingUp, TrendingDown, Minus } from 'lucide-react'
import toast from 'react-hot-toast'

// ============ АНИМИРОВАННЫЕ КОМПОНЕНТЫ ============

function AnimatedNumber({ value, decimals = 0, duration = 1000 }: { 
  value: number; decimals?: number; duration?: number 
}) {
  const [display, setDisplay] = useState(0)
  const startRef = useRef(0)
  const startTimeRef = useRef<number | null>(null)

  useEffect(() => {
    startRef.current = display
    startTimeRef.current = null

    const animate = (timestamp: number) => {
      if (!startTimeRef.current) startTimeRef.current = timestamp
      const progress = Math.min((timestamp - startTimeRef.current) / duration, 1)
      const eased = 1 - Math.pow(1 - progress, 3)
      const current = startRef.current + (value - startRef.current) * eased
      setDisplay(current)

      if (progress < 1) requestAnimationFrame(animate)
    }

    requestAnimationFrame(animate)
  }, [value, duration])

  return <>{display.toFixed(decimals)}</>
}

function AnimatedCircle({ percentage, color, size = 60 }: { 
  percentage: number; color: string; size?: number 
}) {
  const [animated, setAnimated] = useState(0)
  const radius = (size - 8) / 2
  const circumference = 2 * Math.PI * radius

  useEffect(() => {
    const timer = setTimeout(() => setAnimated(percentage), 100)
    return () => clearTimeout(timer)
  }, [percentage])

  const strokeDashoffset = circumference - (animated / 100) * circumference

  return (
    <svg width={size} height={size} className="transform -rotate-90">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        className="text-gray-200 dark:text-gray-700"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth="4"
        strokeDasharray={circumference}
        strokeDashoffset={strokeDashoffset}
        strokeLinecap="round"
        className="transition-all duration-1000 ease-out"
      />
    </svg>
  )
}

function AnimatedProgressBar({ percentage, color }: { percentage: number; color: string }) {
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const timer = setTimeout(() => setWidth(Math.min(percentage, 100)), 200)
    return () => clearTimeout(timer)
  }, [percentage])

  return (
    <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
      <div
        className="h-full rounded-full transition-all duration-1000 ease-out"
        style={{ width: `${width}%`, backgroundColor: color }}
      />
    </div>
  )
}

function StatCard({ 
  children, 
  delay = 0,
  className = ''
}: { 
  children: React.ReactNode; 
  delay?: number;
  className?: string;
}) {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), delay)
    return () => clearTimeout(timer)
  }, [delay])

  return (
    <div
      className={`
        bg-white dark:bg-gray-800 rounded-2xl p-6 shadow-lg
        border border-gray-100 dark:border-gray-700
        transition-all duration-500 ease-out
        hover:shadow-xl hover:-translate-y-1
        ${visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'}
        ${className}
      `}
    >
      {children}
    </div>
  )
}

function TrendIndicator({ value, suffix = '%' }: { value: number; suffix?: string }) {
  const isPositive = value > 0
  const isNegative = value < 0
  const Icon = isPositive ? TrendingUp : isNegative ? TrendingDown : Minus
  const color = isPositive ? 'text-emerald-600' : isNegative ? 'text-red-600' : 'text-gray-600'
  const bg = isPositive ? 'bg-emerald-50 dark:bg-emerald-900/20' : isNegative ? 'bg-red-50 dark:bg-red-900/20' : 'bg-gray-50 dark:bg-gray-700'

  return (
    <div className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg ${bg} ${color} text-sm font-semibold`}>
      <Icon size={14} />
      <span>{Math.abs(value).toFixed(1)}{suffix}</span>
    </div>
  )
}

// ============ ОСНОВНАЯ СТРАНИЦА ============

export default function StatsPage() {
  const { profile, isAdmin, accessibleUnitIds } = useAuth()
  const [period, setPeriod] = useState<'today' | 'week' | 'month' | 'year'>('month')
  const [loading, setLoading] = useState(true)
  const [stats, setStats] = useState({
    fuelUsed: { diesel: 0, petrol: 0, total: 0 },
    fuelFilled: { diesel: 0, petrol: 0, total: 0, count: 0 },
    fuelRemaining: { diesel: 0, petrol: 0, total: 0, capacity: 0 },
    vehicles: { active: 0, total: 0, units: 0 },
    trends: { fuelUsed: 0, fuelFilled: 0 }
  })

  useEffect(() => {
    if (!profile) return
    
    async function loadStats() {
      setLoading(true)
      
      try {
        // Получаем даты периода
        const now = new Date()
        let startDate: Date
        let endDate = now
        
        switch (period) {
          case 'today':
            startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate())
            break
          case 'week':
            startDate = new Date(now)
            startDate.setDate(now.getDate() - 7)
            break
          case 'month':
            startDate = new Date(now.getFullYear(), now.getMonth(), 1)
            break
          case 'year':
            startDate = new Date(now.getFullYear(), 0, 1)
            break
        }

        const startStr = startDate.toISOString().split('T')[0]
        const endStr = endDate.toISOString().split('T')[0]

        // Загружаем данные через RPC или напрямую
        const { data: trips, error } = await supabase
          .from('trips')
          .select('fuel_used, fuel_filled, vehicle_id, trip_date, fuel_type')
          .gte('trip_date', startStr)
          .lte('trip_date', endStr)

        if (error) throw error

        // Агрегируем данные
        let dieselUsed = 0
        let petrolUsed = 0
        let dieselFilled = 0
        let petrolFilled = 0
        let fillCount = 0

        trips?.forEach((trip: any) => {
          const fuelType = trip.fuel_type || 'ДТ'
          const isDiesel = fuelType.toUpperCase().includes('ДТ')
          
          dieselUsed += isDiesel ? (trip.fuel_used || 0) : 0
          petrolUsed += isDiesel ? 0 : (trip.fuel_used || 0)
          dieselFilled += isDiesel ? (trip.fuel_filled || 0) : 0
          petrolFilled += isDiesel ? 0 : (trip.fuel_filled || 0)
          
          if (trip.fuel_filled > 0) fillCount++
        })

        // Загружаем текущие остатки
        const { data: vehicles } = await supabase
          .from('vehicles')
          .select('id, fuel_type, tank_capacity, is_active, unit_id')

        let dieselRemaining = 0
        let petrolRemaining = 0
        let totalCapacity = 0
        let activeVehicles = 0
        const units = new Set<string>()

        vehicles?.forEach((v: any) => {
          if (v.is_active) {
            activeVehicles++
            if (v.unit_id) units.add(v.unit_id)
            
            const isDiesel = (v.fuel_type || 'ДТ').toUpperCase().includes('ДТ')
            totalCapacity += v.tank_capacity || 0
            
            // Здесь нужно получить актуальный остаток из последней записи trips
            // Для упрощения используем 0 (в реальном коде нужно JOIN с trips)
          }
        })

        setStats({
          fuelUsed: {
            diesel: dieselUsed,
            petrol: petrolUsed,
            total: dieselUsed + petrolUsed
          },
          fuelFilled: {
            diesel: dieselFilled,
            petrol: petrolFilled,
            total: dieselFilled + petrolFilled,
            count: fillCount
          },
          fuelRemaining: {
            diesel: dieselRemaining,
            petrol: petrolRemaining,
            total: dieselRemaining + petrolRemaining,
            capacity: totalCapacity
          },
          vehicles: {
            active: activeVehicles,
            total: vehicles?.length || 0,
            units: units.size
          },
          trends: { fuelUsed: 0, fuelFilled: 0 } // Здесь нужно сравнение с прошлым периодом
        })

      } catch (err: any) {
        toast.error('Ошибка загрузки статистики: ' + err.message)
      } finally {
        setLoading(false)
      }
    }

    loadStats()
  }, [profile, period])

  const dieselShare = stats.fuelUsed.total > 0 ? (stats.fuelUsed.diesel / stats.fuelUsed.total) * 100 : 0
  const petrolShare = stats.fuelUsed.total > 0 ? (stats.fuelUsed.petrol / stats.fuelUsed.total) * 100 : 0
  const dieselFillPercent = stats.fuelRemaining.capacity > 0 ? (stats.fuelRemaining.diesel / stats.fuelRemaining.capacity) * 100 : 0
  const petrolFillPercent = stats.fuelRemaining.capacity > 0 ? (stats.fuelRemaining.petrol / stats.fuelRemaining.capacity) * 100 : 0

  if (loading) {
    return (
      <div className="flex justify-center items-center min-h-[400px]">
        <div className="w-12 h-12 border-4 border-primary-200 border-t-primary-700 rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Сводка</h1>
        <div className="flex gap-2">
          {(['today', 'week', 'month', 'year'] as const).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
                period === p
                  ? 'bg-primary-700 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300'
              }`}
            >
              {p === 'today' ? 'Сегодня' : p === 'week' ? 'Неделя' : p === 'month' ? 'Месяц' : 'Год'}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {/* Карточка 1: Расход топлива */}
        <StatCard delay={0}>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
                <Fuel className="text-red-600" size={20} />
              </div>
              <h3 className="font-bold text-gray-900 dark:text-white">Расход</h3>
            </div>
          </div>

          <div className="flex items-end gap-2 mb-4">
            <span className="text-3xl font-bold text-gray-900 dark:text-white">
              <AnimatedNumber value={stats.fuelUsed.total} decimals={2} />
            </span>
            <span className="text-sm text-gray-500 dark:text-gray-400 mb-1">л</span>
          </div>

          <div className="space-y-2 mb-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-blue-500" />
                <span className="text-sm text-gray-600 dark:text-gray-300">ДТ</span>
              </div>
              <span className="text-sm font-semibold text-gray-900 dark:text-white">
                <AnimatedNumber value={stats.fuelUsed.diesel} decimals={2} /> л
              </span>
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-orange-500" />
                <span className="text-sm text-gray-600 dark:text-gray-300">Бензин</span>
              </div>
              <span className="text-sm font-semibold text-gray-900 dark:text-white">
                <AnimatedNumber value={stats.fuelUsed.petrol} decimals={2} /> л
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-gray-100 dark:border-gray-700">
            <TrendIndicator value={stats.trends.fuelUsed} />
            <div className="flex gap-2">
              <AnimatedCircle percentage={dieselShare} color="#3b82f6" size={40} />
              <AnimatedCircle percentage={petrolShare} color="#f97316" size={40} />
            </div>
          </div>
        </StatCard>

        {/* Карточка 2: Заправки */}
        <StatCard delay={100}>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center">
                <Droplets className="text-emerald-600" size={20} />
              </div>
              <h3 className="font-bold text-gray-900 dark:text-white">Заправки</h3>
            </div>
          </div>

          <div className="flex items-end gap-2 mb-4">
            <span className="text-3xl font-bold text-gray-900 dark:text-white">
              <AnimatedNumber value={stats.fuelFilled.total} decimals={2} />
            </span>
            <span className="text-sm text-gray-500 dark:text-gray-400 mb-1">л</span>
          </div>

          <div className="space-y-2 mb-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-blue-500" />
                <span className="text-sm text-gray-600 dark:text-gray-300">ДТ</span>
              </div>
              <span className="text-sm font-semibold text-gray-900 dark:text-white">
                <AnimatedNumber value={stats.fuelFilled.diesel} decimals={2} /> л
              </span>
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-orange-500" />
                <span className="text-sm text-gray-600 dark:text-gray-300">Бензин</span>
              </div>
              <span className="text-sm font-semibold text-gray-900 dark:text-white">
                <AnimatedNumber value={stats.fuelFilled.petrol} decimals={2} /> л
              </span>
            </div>
          </div>

          <div className="pt-4 border-t border-gray-100 dark:border-gray-700">
            <TrendIndicator value={stats.trends.fuelFilled} />
          </div>
        </StatCard>

        {/* Карточка 3: Остаток в баках */}
        <StatCard delay={200}>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
                <Gauge className="text-blue-600" size={20} />
              </div>
              <h3 className="font-bold text-gray-900 dark:text-white">Остаток в баках</h3>
            </div>
          </div>

          <div className="flex items-end gap-2 mb-4">
            <span className="text-3xl font-bold text-gray-900 dark:text-white">
              <AnimatedNumber value={stats.fuelRemaining.total} decimals={2} />
            </span>
            <span className="text-sm text-gray-500 dark:text-gray-400 mb-1">л</span>
          </div>

          <div className="space-y-3 mb-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-blue-500" />
                  <span className="text-sm text-gray-600 dark:text-gray-300">ДТ</span>
                </div>
                <span className="text-sm font-semibold text-gray-900 dark:text-white">
                  <AnimatedNumber value={stats.fuelRemaining.diesel} decimals={2} /> л
                </span>
              </div>
              <AnimatedProgressBar percentage={dieselFillPercent} color="#3b82f6" />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-orange-500" />
                  <span className="text-sm text-gray-600 dark:text-gray-300">Бензин</span>
                </div>
                <span className="text-sm font-semibold text-gray-900 dark:text-white">
                  <AnimatedNumber value={stats.fuelRemaining.petrol} decimals={2} /> л
                </span>
              </div>
              <AnimatedProgressBar percentage={petrolFillPercent} color="#f97316" />
            </div>
          </div>

          <div className="pt-4 border-t border-gray-100 dark:border-gray-700">
            <div className="text-xs text-gray-500 dark:text-gray-400">
              Объём баков: <span className="font-semibold text-gray-900 dark:text-white">
                <AnimatedNumber value={stats.fuelRemaining.capacity} decimals={0} /> л
              </span>
            </div>
          </div>
        </StatCard>

        {/* Карточка 4: Техника в работе */}
        <StatCard delay={300}>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                <Truck className="text-green-600" size={20} />
              </div>
              <h3 className="font-bold text-gray-900 dark:text-white">В эксплуатации</h3>
            </div>
          </div>

          <div className="flex items-end gap-2 mb-4">
            <span className="text-3xl font-bold text-gray-900 dark:text-white">
              <AnimatedNumber value={stats.vehicles.active} decimals={0} />
            </span>
            <span className="text-sm text-gray-500 dark:text-gray-400 mb-1">ед.</span>
          </div>

          <div className="space-y-2 mb-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-600 dark:text-gray-300">Всего в парке</span>
              <span className="text-sm font-semibold text-gray-900 dark:text-white">{stats.vehicles.total} ед.</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-gray-600 dark:text-gray-300">Подразделений</span>
              <span className="text-sm font-semibold text-gray-900 dark:text-white">{stats.vehicles.units}</span>
            </div>
          </div>

          <div className="pt-4 border-t border-gray-100 dark:border-gray-700">
            <AnimatedProgressBar 
              percentage={stats.vehicles.total > 0 ? (stats.vehicles.active / stats.vehicles.total) * 100 : 0} 
              color="#10b981" 
            />
            <div className="text-xs text-gray-500 dark:text-gray-400 mt-2 text-center">
              {stats.vehicles.total > 0 ? Math.round((stats.vehicles.active / stats.vehicles.total) * 100) : 0}% от парка
            </div>
          </div>
        </StatCard>
      </div>
    </div>
  )
}
