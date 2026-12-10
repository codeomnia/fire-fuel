import { Truck } from 'lucide-react'
import type { Vehicle, VehicleCard } from '@/types/database'
import { normalizePlate, plural } from '@/lib/vehicleCard'

type Props = {
  vehicles: Vehicle[]
  cards: Record<string, VehicleCard>
  activeId: string
  onSelect: (id: string) => void
}

export default function VehicleTabs({ vehicles, cards, activeId, onSelect }: Props) {
  if (vehicles.length === 0) return null

  return (
    <div className="card p-3 sm:p-4">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-600 dark:text-[#c9bbb5]">
        <Truck size={16} />
        Автомобили ({vehicles.length})
      </div>
      <div className="flex snap-x gap-2 overflow-x-auto pb-1">
        {vehicles.map((v) => {
          const active = v.id === activeId
          const card = cards[v.id]
          const count = card?.trips_count ?? 0
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => onSelect(v.id)}
              aria-current={active ? 'page' : undefined}
              className={`w-[112px] shrink-0 snap-start rounded-xl border px-3 py-2 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
                active
                  ? 'border-primary-500 bg-primary-50 shadow-soft dark:border-primary-400 dark:bg-[#351615]'
                  : 'border-gray-200 bg-white hover:bg-gray-50 dark:border-[#332c29] dark:bg-[#1e1a18] dark:hover:bg-[#26211e]'
              }`}
            >
              <div
                className={`text-sm font-extrabold leading-tight ${
                  active ? 'text-primary-800 dark:text-[#ffd4cc]' : 'text-gray-800 dark:text-[#f1e9e5]'
                }`}
              >
                {normalizePlate(v.plate)}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-gray-500 dark:text-[#b3a49e]">
                {v.brand}
              </div>
              <div className="mt-1.5">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    count > 0
                      ? 'bg-primary-100 text-primary-800 dark:bg-[#431b19] dark:text-[#ffb8ad]'
                      : 'bg-gray-100 text-gray-500 dark:bg-[#2b2521] dark:text-[#9b8c86]'
                  }`}
                >
                  {count > 0 ? `${count} ${plural(count, ['выезд', 'выезда', 'выездов'])}` : 'нет выездов'}
                </span>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
