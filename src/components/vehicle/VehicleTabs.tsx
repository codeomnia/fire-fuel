import { useState, useMemo } from 'react'
import { Truck } from 'lucide-react'
import type { Vehicle, VehicleCard } from '@/types/database'
import { normalizePlate, plural } from '@/lib/vehicleCard'
import SearchCombobox, { type ComboOption } from '@/components/SearchCombobox'

type Props = {
  vehicles: Vehicle[]
  cards: Record<string, VehicleCard>
  activeId: string
  onSelect: (id: string) => void
}

export default function VehicleTabs({ vehicles, cards, activeId, onSelect }: Props) {
  const [query, setQuery] = useState('')

  // Сортировка: сначала с выездами (по убыванию), потом без (по алфавиту)
  const sorted = useMemo(() => {
    return [...vehicles].sort((a, b) => {
      const aCount = cards[a.id]?.trips_count ?? 0
      const bCount = cards[b.id]?.trips_count ?? 0
      const aHas = aCount > 0
      const bHas = bCount > 0
      if (aHas && !bHas) return -1
      if (!aHas && bHas) return 1
      if (aHas && bHas) return bCount - aCount
      return a.plate.localeCompare(b.plate)
    })
  }, [vehicles, cards])

  // Фильтрация по поиску
  const filtered = useMemo(() => {
    if (!query.trim()) return sorted
    const raw = query.trim().toLowerCase()
    const needle = normalizePlate(query).toLowerCase()
    const matches = (text: string) =>
      text.toLowerCase().includes(raw) || normalizePlate(text).toLowerCase().includes(needle)
    return sorted.filter((v) => matches(v.plate) || matches(v.brand || '') || matches(v.unit?.name || ''))
  }, [sorted, query])

  const searchOptions = useMemo<ComboOption[]>(
    () =>
      sorted.map((v) => ({
        value: v.id,
        label: normalizePlate(v.plate),
        sublabel: [v.brand, v.unit?.name].filter(Boolean).join(' · ') || undefined,
      })),
    [sorted]
  )

  if (vehicles.length === 0) return null

  return (
    <div className="card p-3 sm:p-4 space-y-3">
      {/* Заголовок + поиск */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-gray-600 dark:text-[#c9bbb5]">
          <Truck size={16} />
          Автомобили ({filtered.length}{filtered.length !== vehicles.length ? ` / ${vehicles.length}` : ''})
        </div>
        <SearchCombobox
          wrapperClassName="w-full sm:w-72"
          inputClassName="!min-h-[36px] !pl-9 !text-sm"
          value={query}
          onChange={setQuery}
          onSelect={(o) => setQuery(o.label)}
          options={searchOptions}
          placeholder="Поиск по номеру, марке, подразделению..."
          ariaLabel="Поиск автомобиля"
          emptyText="Ничего не найдено"
          clearable
        />
      </div>

      {/* Десктоп: сетка с адаптивным числом колонок */}
      <div className="hidden md:grid md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 gap-2">
        {filtered.map((v) => {
          const active = v.id === activeId
          const count = cards[v.id]?.trips_count ?? 0
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => onSelect(v.id)}
              className={`rounded-lg border px-2 py-2 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
                active
                  ? 'border-primary-500 bg-primary-50 shadow-sm dark:border-primary-400 dark:bg-[#351615]'
                  : 'border-gray-200 bg-white hover:bg-gray-50 hover:border-gray-300 dark:border-[#332c29] dark:bg-[#1e1a18] dark:hover:bg-[#26211e]'
              }`}
            >
              <div className={`text-sm font-extrabold leading-tight truncate ${
                active ? 'text-primary-800 dark:text-[#ffd4cc]' : 'text-gray-800 dark:text-[#f1e9e5]'
              }`}>
                {normalizePlate(v.plate)}
              </div>
              <div className={`mt-1 text-[10px] font-bold ${
                count > 0
                  ? 'text-primary-700 dark:text-[#ffa294]'
                  : 'text-gray-400 dark:text-[#9b8c86]'
              }`}>
                {count > 0 ? `${count} ${plural(count, ['выезд', 'выезда', 'выездов'])}` : '—'}
              </div>
            </button>
          )
        })}
      </div>

      {/* Мобильный: карусель */}
      <div className="md:hidden flex snap-x gap-2 overflow-x-auto pb-1">
        {filtered.map((v) => {
          const active = v.id === activeId
          const count = cards[v.id]?.trips_count ?? 0
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => onSelect(v.id)}
              className={`w-[120px] shrink-0 snap-start rounded-xl border px-3 py-2 text-left transition ${
                active
                  ? 'border-primary-500 bg-primary-50 dark:border-primary-400 dark:bg-[#351615]'
                  : 'border-gray-200 bg-white dark:border-[#332c29] dark:bg-[#1e1a18]'
              }`}
            >
              <div className={`text-sm font-extrabold leading-tight truncate ${
                active ? 'text-primary-800 dark:text-[#ffd4cc]' : 'text-gray-800 dark:text-[#f1e9e5]'
              }`}>
                {normalizePlate(v.plate)}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-gray-500 dark:text-[#b3a49e]">
                {v.brand}
              </div>
              <div className="mt-1.5">
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  count > 0
                    ? 'bg-primary-100 text-primary-800 dark:bg-[#431b19] dark:text-[#ffb8ad]'
                    : 'bg-gray-100 text-gray-500 dark:bg-[#2b2521] dark:text-[#9b8c86]'
                }`}>
                  {count > 0 ? `${count} ${plural(count, ['выезд', 'выезда', 'выездов'])}` : 'нет выездов'}
                </span>
              </div>
            </button>
          )
        })}
      </div>

      {filtered.length === 0 && (
        <div className="text-center py-6 text-sm text-gray-500 dark:text-[#9b8c86]">
          Ничего не найдено по запросу «{query}»
        </div>
      )}
    </div>
  )
}
