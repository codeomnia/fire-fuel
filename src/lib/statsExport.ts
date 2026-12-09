import { format } from 'date-fns'
import { supabase } from '@/lib/supabase'
import {
  buildStatsWorkbook,
  computeFillPct,
  makeTotals,
  type ReportUnit,
  type ReportVehicle,
} from './statsWorkbook'

type BreakdownRow = {
  id: string
  label: string
  sublabel: string | null
  diesel_used: number | string
  petrol_used: number | string
  diesel_filled: number | string
  petrol_filled: number | string
  trips: number | string
}

type VehicleRow = {
  vehicle_id: string
  unit_id: string
  plate: string
  brand: string
  fuel_type: string | null
  tank_capacity: number | null
  is_active: boolean
  fuel_left: number | string
}

function normalizeFuelType(fuelType: string | null): 'diesel' | 'petrol' {
  if (!fuelType) return 'diesel'
  const value = fuelType.toUpperCase()
  return value.includes('ДТ') || value.includes('DT') || value.includes('ДИЗ')
    ? 'diesel'
    : 'petrol'
}

function buildUnitReport(
  unit: { id: string; name: string },
  breakdown: BreakdownRow[],
  vehicles: VehicleRow[]
): ReportUnit {
  const byVehicle = new Map(breakdown.map((row) => [row.id, row]))
  const rows: ReportVehicle[] = vehicles.map((vehicle) => {
    const used = byVehicle.get(vehicle.vehicle_id)
    const kind = normalizeFuelType(vehicle.fuel_type)
    const active = Boolean(vehicle.is_active)
    const left = active ? Number(vehicle.fuel_left || 0) : 0
    const capacity = active ? Number(vehicle.tank_capacity || 0) : 0

    return {
      plate: vehicle.plate,
      brand: vehicle.brand,
      fuelType: kind === 'diesel' ? 'ДТ' : 'Бензин',
      active,
      dieselUsed: Number(used?.diesel_used || 0),
      petrolUsed: Number(used?.petrol_used || 0),
      dieselFilled: Number(used?.diesel_filled || 0),
      petrolFilled: Number(used?.petrol_filled || 0),
      dieselLeft: kind === 'diesel' ? left : 0,
      petrolLeft: kind === 'petrol' ? left : 0,
      capacity,
      fillPct: computeFillPct(left, capacity),
      trips: Number(used?.trips || 0),
    }
  })

  for (const used of breakdown) {
    if (vehicles.some((vehicle) => vehicle.vehicle_id === used.id)) continue
    rows.push({
      plate: used.label,
      brand: used.sublabel ?? '',
      fuelType: '—',
      active: true,
      dieselUsed: Number(used.diesel_used || 0),
      petrolUsed: Number(used.petrol_used || 0),
      dieselFilled: Number(used.diesel_filled || 0),
      petrolFilled: Number(used.petrol_filled || 0),
      dieselLeft: 0,
      petrolLeft: 0,
      capacity: 0,
      fillPct: null,
      trips: Number(used.trips || 0),
    })
  }

  rows.sort(
    (a, b) => Number(b.active) - Number(a.active) || a.plate.localeCompare(b.plate, 'ru')
  )

  return { id: unit.id, name: unit.name, rows, totals: makeTotals(rows) }
}

function safeFilenamePart(value: string) {
  return value
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export async function exportStatsWorkbook({
  units,
  from,
  to,
}: {
  units: { id: string; name: string }[]
  from: Date
  to: Date
}) {
  if (units.length === 0) throw new Error('Нет подразделений для выгрузки')

  const fromIso = format(from, 'yyyy-MM-dd')
  const toIso = format(to, 'yyyy-MM-dd')

  const [vehiclesResult, ...breakdownResults] = await Promise.all([
    supabase.rpc('fuel_stats_vehicles', { p_unit_ids: units.map((unit) => unit.id) }),
    ...units.map((unit) =>
      supabase.rpc('fuel_stats_breakdown', {
        p_from: fromIso,
        p_to: toIso,
        p_unit_ids: [unit.id],
      })
    ),
  ])

  if (vehiclesResult.error) throw vehiclesResult.error
  const vehicles = ((vehiclesResult.data as VehicleRow[] | null) ?? [])

  const reports = units.map((unit, index) => {
    const result = breakdownResults[index]
    if (result.error) throw result.error
    const breakdown = ((result.data as BreakdownRow[] | null) ?? [])
    return buildUnitReport(
      unit,
      breakdown,
      vehicles.filter((vehicle) => vehicle.unit_id === unit.id)
    )
  })

  const module = await import('xlsx')
  const xlsx = ((module as unknown as { default?: typeof module }).default ??
    module) as typeof module
  const workbook = buildStatsWorkbook(xlsx, reports, {
    from,
    to,
    generatedAt: new Date(),
  })

  const baseName =
    units.length === 1
      ? `Сводка_${units[0].name}`
      : `Сводка_${units.length}_подразделений`
  const filename = `${safeFilenamePart(baseName)}_${fromIso}_${toIso}.xlsx`

  xlsx.writeFile(workbook, filename)
}
