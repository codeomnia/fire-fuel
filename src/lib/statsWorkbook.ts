import { format } from 'date-fns'
import type * as XLSXNS from 'xlsx'

export type XlsxApi = typeof XLSXNS

export type ReportVehicle = {
  plate: string
  brand: string
  fuelType: string
  active: boolean
  dieselUsed: number
  petrolUsed: number
  dieselFilled: number
  petrolFilled: number
  dieselLeft: number
  petrolLeft: number
  capacity: number
  fillPct: number | null
  trips: number
}

export type ReportTotals = {
  dieselUsed: number
  petrolUsed: number
  dieselFilled: number
  petrolFilled: number
  dieselLeft: number
  petrolLeft: number
  capacity: number
  fillPct: number | null
  active: number
  withCapacity: number
  total: number
  trips: number
}

export type ReportUnit = {
  id: string
  name: string
  rows: ReportVehicle[]
  totals: ReportTotals
}

export type WorkbookMeta = {
  from: Date
  to: Date
  generatedAt: Date
}

const round3 = (value: number) => Math.round(value * 1000) / 1000

export function computeFillPct(left: number, capacity: number): number | null {
  if (capacity <= 0) return null
  const pct = (left / capacity) * 100
  return Math.round(Math.max(0, Math.min(100, pct)) * 10) / 10
}

export function makeTotals(rows: ReportVehicle[]): ReportTotals {
  const acc = rows.reduce(
    (sum, row) => {
      sum.dieselUsed += row.dieselUsed
      sum.petrolUsed += row.petrolUsed
      sum.dieselFilled += row.dieselFilled
      sum.petrolFilled += row.petrolFilled
      sum.dieselLeft += row.dieselLeft
      sum.petrolLeft += row.petrolLeft
      sum.capacity += row.capacity
      sum.trips += row.trips
      if (row.active) sum.active += 1
      return sum
    },
    {
      dieselUsed: 0,
      petrolUsed: 0,
      dieselFilled: 0,
      petrolFilled: 0,
      dieselLeft: 0,
      petrolLeft: 0,
      capacity: 0,
      trips: 0,
      active: 0,
    }
  )

  const leftWithCapacity = rows.reduce(
    (sum, row) => (row.capacity > 0 ? sum + row.dieselLeft + row.petrolLeft : sum),
    0
  )
  const withCapacity = rows.filter((row) => row.capacity > 0).length

  return {
    dieselUsed: round3(acc.dieselUsed),
    petrolUsed: round3(acc.petrolUsed),
    dieselFilled: round3(acc.dieselFilled),
    petrolFilled: round3(acc.petrolFilled),
    dieselLeft: round3(acc.dieselLeft),
    petrolLeft: round3(acc.petrolLeft),
    capacity: round3(acc.capacity),
    fillPct: computeFillPct(leftWithCapacity, acc.capacity),
    active: acc.active,
    withCapacity,
    total: rows.length,
    trips: acc.trips,
  }
}

function sheetName(rawName: string, used: Set<string>) {
  const base =
    rawName
      .replace(/ по охране/gi, '')
      .replace(/[\\/?*[\]:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 31) || 'Подразделение'

  let candidate = base
  let index = 2
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` (${index})`
    candidate = base.slice(0, 31 - suffix.length) + suffix
    index += 1
  }
  used.add(candidate.toLowerCase())
  return candidate
}

const pctCell = (pct: number | null) => (pct === null ? '—' : pct)

export function buildStatsWorkbook(
  xlsx: XlsxApi,
  reports: ReportUnit[],
  meta: WorkbookMeta
): XLSXNS.WorkBook {
  const workbook = xlsx.utils.book_new()
  const usedNames = new Set<string>(['сводка'])
  const period = `${format(meta.from, 'dd.MM.yyyy')} — ${format(meta.to, 'dd.MM.yyyy')}`
  const generated = format(meta.generatedAt, 'dd.MM.yyyy HH:mm')

  const summaryHeader = [
    'Подразделение',
    'Расход ДТ, л',
    'Расход бензина, л',
    'Заправлено ДТ, л',
    'Заправлено бензина, л',
    'Остаток ДТ, л',
    'Остаток бензина, л',
    'Объём баков, л',
    'Заполнение, %',
    'В эксплуатации',
    'Всего техники',
  ]

  const overall = makeTotals(reports.flatMap((report) => report.rows))

  const summaryRows: (string | number)[][] = [
    ['Сводка по расходу и заправке топлива'],
    ['Период', period],
    ['Сформировано', generated],
    [],
    summaryHeader,
    ...reports.map((report) => [
      report.name,
      report.totals.dieselUsed,
      report.totals.petrolUsed,
      report.totals.dieselFilled,
      report.totals.petrolFilled,
      report.totals.dieselLeft,
      report.totals.petrolLeft,
      report.totals.capacity,
      pctCell(report.totals.fillPct),
      report.totals.active,
      report.totals.total,
    ]),
    [
      'Итого',
      overall.dieselUsed,
      overall.petrolUsed,
      overall.dieselFilled,
      overall.petrolFilled,
      overall.dieselLeft,
      overall.petrolLeft,
      overall.capacity,
      pctCell(overall.fillPct),
      overall.active,
      overall.total,
    ],
  ]

  if (overall.withCapacity < overall.active) {
    summaryRows.push([], [
      `Примечание: ёмкость баков указана для ${overall.withCapacity} из ${overall.active} ед. в эксплуатации. Процент заполнения рассчитан только по машинам с указанной ёмкостью.`,
    ])
  }

  const summarySheet = xlsx.utils.aoa_to_sheet(summaryRows)
  summarySheet['!cols'] = [
    { wch: 34 },
    { wch: 15 },
    { wch: 18 },
    { wch: 17 },
    { wch: 20 },
    { wch: 16 },
    { wch: 19 },
    { wch: 16 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
  ]
  summarySheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: summaryHeader.length - 1 } }]
  xlsx.utils.book_append_sheet(workbook, summarySheet, 'Сводка')

  for (const report of reports) {
    const header = [
      'Машина',
      'Марка',
      'Топливо',
      'Статус',
      'Расход ДТ, л',
      'Расход бензина, л',
      'Заправлено ДТ, л',
      'Заправлено бензина, л',
      'Остаток ДТ, л',
      'Остаток бензина, л',
      'Бак, л',
      'Заполнение, %',
      'Рейсов',
    ]

    const rows: (string | number)[][] = [
      ['Подразделение:', report.name],
      ['Период:', period],
      ['Сформировано:', generated],
      [],
      header,
      ...report.rows.map((row) => [
        row.plate,
        row.brand,
        row.fuelType,
        row.active ? 'В эксплуатации' : 'Не в эксплуатации',
        row.dieselUsed,
        row.petrolUsed,
        row.dieselFilled,
        row.petrolFilled,
        row.dieselLeft,
        row.petrolLeft,
        row.capacity,
        pctCell(row.fillPct),
        row.trips,
      ]),
      [
        'Итого',
        '',
        '',
        '',
        report.totals.dieselUsed,
        report.totals.petrolUsed,
        report.totals.dieselFilled,
        report.totals.petrolFilled,
        report.totals.dieselLeft,
        report.totals.petrolLeft,
        report.totals.capacity,
        pctCell(report.totals.fillPct),
        report.totals.trips,
      ],
    ]

    if (report.totals.withCapacity < report.totals.active) {
      rows.push([], [
        `Примечание: ёмкость баков указана для ${report.totals.withCapacity} из ${report.totals.active} ед. в эксплуатации. Процент заполнения рассчитан только по машинам с указанной ёмкостью.`,
      ])
    }

    const ws = xlsx.utils.aoa_to_sheet(rows)
    ws['!cols'] = [
      { wch: 16 },
      { wch: 30 },
      { wch: 12 },
      { wch: 20 },
      { wch: 15 },
      { wch: 18 },
      { wch: 17 },
      { wch: 20 },
      { wch: 16 },
      { wch: 19 },
      { wch: 10 },
      { wch: 14 },
      { wch: 10 },
    ]
    ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: header.length - 1 } }]
    xlsx.utils.book_append_sheet(workbook, ws, sheetName(report.name, usedNames))
  }

  return workbook
}
