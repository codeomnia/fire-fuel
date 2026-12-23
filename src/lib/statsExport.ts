import { format } from 'date-fns'
import { supabase } from '@/lib/supabase'
import {
  buildStatsWorkbook,
  computeFillPct,
  makeTotals,
  type ReportAttention,
  type ReportDynamicRow,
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

type SeriesRow = {
  bucket: string
  diesel_used: number | string
  petrol_used: number | string
  diesel_filled: number | string
  petrol_filled: number | string
  trips: number | string
}

type BalanceRow = {
  bucket: string
  diesel_left: number | string
  petrol_left: number | string
}

type AttentionVehicleRow = {
  vehicle_id: string
  unit_id: string
  unit_name: string
  plate: string
  brand: string
  fuel_type: string | null
  tank_capacity: number | string | null
  fuel_left: number | string | null
  trips_count: number | string | null
  diesel_used: number | string | null
  petrol_used: number | string | null
}

type AttentionPayload = {
  vehicles: AttentionVehicleRow[] | null
  no_order_trips: number | string | null
  unclosed_month: string | null
  unclosed_units: { id: string; name: string; trips_count: number | string | null }[] | null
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
  const unitIds = units.map((unit) => unit.id)

  const [vehiclesResult, seriesResult, balanceResult, attentionResult, ...breakdownResults] =
    await Promise.all([
      supabase.rpc('fuel_stats_vehicles', { p_unit_ids: unitIds }),
      supabase.rpc('fuel_stats_series', {
        p_gran: 'day',
        p_from: fromIso,
        p_to: toIso,
        p_unit_ids: unitIds,
      }),
      supabase.rpc('fuel_stats_balance_series', {
        p_gran: 'day',
        p_from: fromIso,
        p_to: toIso,
        p_unit_ids: unitIds,
      }),
      supabase.rpc('fuel_stats_attention', {
        p_from: fromIso,
        p_to: toIso,
        p_unit_ids: unitIds,
      }),
      ...units.map((unit) =>
        supabase.rpc('fuel_stats_breakdown', {
          p_from: fromIso,
          p_to: toIso,
          p_unit_ids: [unit.id],
        })
      ),
    ])

  if (vehiclesResult.error) throw vehiclesResult.error
  if (seriesResult.error) throw seriesResult.error
  if (balanceResult.error) throw balanceResult.error
  if (attentionResult.error) throw attentionResult.error

  const vehicles = ((vehiclesResult.data as VehicleRow[] | null) ?? [])
  const series = ((seriesResult.data as SeriesRow[] | null) ?? [])
  const balances = ((balanceResult.data as BalanceRow[] | null) ?? [])
  const attentionPayload = (attentionResult.data as AttentionPayload | null) ?? null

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

  const balanceByBucket = new Map(
    balances.map((row) => [
      String(row.bucket).slice(0, 10),
      {
        diesel: Number(row.diesel_left || 0),
        petrol: Number(row.petrol_left || 0),
      },
    ])
  )

  const dynamics: ReportDynamicRow[] = [...series]
    .sort((a, b) => String(a.bucket).localeCompare(String(b.bucket)))
    .map((row) => {
      const bucket = String(row.bucket).slice(0, 10)
      const balance = balanceByBucket.get(bucket)
      return {
        bucket,
        dieselUsed: Number(row.diesel_used || 0),
        petrolUsed: Number(row.petrol_used || 0),
        dieselFilled: Number(row.diesel_filled || 0),
        petrolFilled: Number(row.petrol_filled || 0),
        trips: Number(row.trips || 0),
        dieselLeft: balance ? balance.diesel : null,
        petrolLeft: balance ? balance.petrol : null,
      }
    })

  const attention: ReportAttention = {
    vehicles: (attentionPayload?.vehicles ?? []).map((vehicle) => {
      const fuelType = normalizeFuelType(vehicle.fuel_type)
      const left = Number(vehicle.fuel_left || 0)
      const capacity = Number(vehicle.tank_capacity || 0)
      const trips = Number(vehicle.trips_count || 0)
      const fillPct =
        capacity > 0 ? Math.round((left / capacity) * 1000) / 10 : null
      const flags: string[] = []
      if (left < 0) flags.push('Отрицательный остаток')
      if (capacity > 0 && left >= 0 && left / capacity < 0.15) flags.push('Остаток < 15%')
      if (trips === 0) flags.push('Без выездов за период')
      return {
        unitName: vehicle.unit_name,
        plate: vehicle.plate,
        brand: vehicle.brand,
        fuelType: fuelType === 'diesel' ? 'ДТ' : 'Бензин',
        fuelLeft: left,
        tankCapacity: capacity,
        fillPct,
        trips,
        dieselUsed: Number(vehicle.diesel_used || 0),
        petrolUsed: Number(vehicle.petrol_used || 0),
        flags,
      }
    }),
    noOrderTrips: Number(attentionPayload?.no_order_trips || 0),
    unclosedMonth: attentionPayload?.unclosed_month ?? null,
    unclosedUnits: (attentionPayload?.unclosed_units ?? []).map((unit) => ({
      name: unit.name,
      tripsCount: Number(unit.trips_count || 0),
    })),
  }

  const module = await import('xlsx')
  const xlsx = ((module as unknown as { default?: typeof module }).default ??
    module) as typeof module
  const workbook = buildStatsWorkbook(
    xlsx,
    reports,
    {
      from,
      to,
      generatedAt: new Date(),
    },
    { attention, dynamics }
  )

  const baseName =
    units.length === 1
      ? `Сводка_${units[0].name}`
      : `Сводка_${units.length}_подразделений`
  const filename = `${safeFilenamePart(baseName)}_${fromIso}_${toIso}.xlsx`

  xlsx.writeFile(workbook, filename)
}
