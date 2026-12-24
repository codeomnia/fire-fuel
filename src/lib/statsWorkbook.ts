import { format, parseISO } from 'date-fns'
import { ru } from 'date-fns/locale'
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

export type ReportDynamicRow = {
  bucket: string
  dieselUsed: number
  petrolUsed: number
  dieselFilled: number
  petrolFilled: number
  trips: number
  dieselLeft: number | null
  petrolLeft: number | null
}

export type ReportAttentionVehicle = {
  unitName: string
  plate: string
  brand: string
  fuelType: string
  fuelLeft: number
  tankCapacity: number
  fillPct: number | null
  trips: number
  dieselUsed: number
  petrolUsed: number
  flags: string[]
}

export type ReportAttention = {
  vehicles: ReportAttentionVehicle[]
  noOrderTrips: number
  unclosedMonth: string | null
  unclosedUnits: { name: string; tripsCount: number }[]
}

export type WorkbookExtras = {
  attention?: ReportAttention
  dynamics?: ReportDynamicRow[]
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
  meta: WorkbookMeta,
  extras: WorkbookExtras = {}
): XLSXNS.WorkBook {
  const workbook = xlsx.utils.book_new()
  const usedNames = new Set<string>(['сводка', 'требует внимания', 'динамика'])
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
      'Выезды',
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

  if (extras.attention) {
    const attention = extras.attention
    const unclosedMonthLabel = attention.unclosedMonth
      ? format(parseISO(attention.unclosedMonth), 'LLLL yyyy', { locale: ru })
      : '—'
    const attentionHeader = [
      'Подразделение',
      'Машина',
      'Марка',
      'Топливо',
      'Остаток, л',
      'Бак, л',
      'Заполнение, %',
      'Выездов за период',
      'Расход ДТ, л',
      'Расход бензина, л',
      'Отклонения',
    ]
    const countWithFlag = (flag: string) =>
      attention.vehicles.filter((vehicle) => vehicle.flags.includes(flag)).length

    const attentionRows: (string | number)[][] = [
      ['Требует внимания'],
      ['Период', period],
      ['Сформировано', generated],
      [],
      ['Сводка отклонений'],
      ['Отрицательный остаток, машин', countWithFlag('Отрицательный остаток')],
      ['Остаток ниже 15%, машин', countWithFlag('Остаток < 15%')],
      ['Без выездов за период, машин', countWithFlag('Без выездов за период')],
      ['Выезды без приказа, шт.', attention.noOrderTrips],
      ['Незакрытый месяц', unclosedMonthLabel],
      ['Незакрытых подразделений', attention.unclosedUnits.length],
    ]
    if (attention.unclosedUnits.length > 0) {
      attentionRows.push([
        'Незакрытые подразделения',
        attention.unclosedUnits
          .map((unit) =>
            unit.tripsCount > 0 ? `${unit.name} (выездов: ${unit.tripsCount})` : unit.name
          )
          .join('; '),
      ])
    }
    attentionRows.push([], ['Машины с отклонениями'], attentionHeader)
    if (attention.vehicles.length === 0) {
      attentionRows.push(['Отклонений по машинам нет'])
    } else {
      for (const vehicle of attention.vehicles) {
        attentionRows.push([
          vehicle.unitName,
          vehicle.plate,
          vehicle.brand,
          vehicle.fuelType,
          round3(vehicle.fuelLeft),
          vehicle.tankCapacity > 0 ? round3(vehicle.tankCapacity) : '—',
          vehicle.fillPct === null ? '—' : vehicle.fillPct,
          vehicle.trips,
          round3(vehicle.dieselUsed),
          round3(vehicle.petrolUsed),
          vehicle.flags.join(', '),
        ])
      }
    }

    const attentionSheet = xlsx.utils.aoa_to_sheet(attentionRows)
    attentionSheet['!cols'] = [
      { wch: 34 },
      { wch: 16 },
      { wch: 30 },
      { wch: 12 },
      { wch: 12 },
      { wch: 10 },
      { wch: 14 },
      { wch: 14 },
      { wch: 15 },
      { wch: 19 },
      { wch: 34 },
    ]
    attentionSheet['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: attentionHeader.length - 1 } },
    ]
    xlsx.utils.book_append_sheet(workbook, attentionSheet, 'Требует внимания')
  }

  if (extras.dynamics) {
    const dynamics = extras.dynamics
    const dynamicsHeader = [
      'Дата',
      'Расход ДТ, л',
      'Расход бензина, л',
      'Заправлено ДТ, л',
      'Заправлено бензина, л',
      'Выезды',
      'Остаток ДТ на конец дня, л',
      'Остаток бензина на конец дня, л',
      'Всего остаток на конец дня, л',
    ]
    const totals = dynamics.reduce(
      (acc, row) => {
        acc.dieselUsed += row.dieselUsed
        acc.petrolUsed += row.petrolUsed
        acc.dieselFilled += row.dieselFilled
        acc.petrolFilled += row.petrolFilled
        acc.trips += row.trips
        return acc
      },
      { dieselUsed: 0, petrolUsed: 0, dieselFilled: 0, petrolFilled: 0, trips: 0 }
    )
    const lastBalance = [...dynamics]
      .reverse()
      .find((row) => row.dieselLeft !== null && row.petrolLeft !== null)
    const finalDieselLeft = lastBalance?.dieselLeft ?? null
    const finalPetrolLeft = lastBalance?.petrolLeft ?? null
    const finalTotalLeft =
      finalDieselLeft !== null && finalPetrolLeft !== null
        ? round3(finalDieselLeft + finalPetrolLeft)
        : null

    const dynamicsRows: (string | number)[][] = [
      ['Динамика по дням'],
      ['Период', period],
      ['Сформировано', generated],
      [],
      dynamicsHeader,
      ...dynamics.map((row) => {
        const hasBalance = row.dieselLeft !== null && row.petrolLeft !== null
        return [
          format(parseISO(row.bucket), 'dd.MM.yyyy'),
          round3(row.dieselUsed),
          round3(row.petrolUsed),
          round3(row.dieselFilled),
          round3(row.petrolFilled),
          row.trips,
          hasBalance ? round3(row.dieselLeft as number) : '—',
          hasBalance ? round3(row.petrolLeft as number) : '—',
          hasBalance ? round3((row.dieselLeft as number) + (row.petrolLeft as number)) : '—',
        ]
      }),
      [
        'Итого / остаток на конец периода',
        round3(totals.dieselUsed),
        round3(totals.petrolUsed),
        round3(totals.dieselFilled),
        round3(totals.petrolFilled),
        totals.trips,
        finalDieselLeft !== null ? round3(finalDieselLeft) : '—',
        finalPetrolLeft !== null ? round3(finalPetrolLeft) : '—',
        finalTotalLeft !== null ? finalTotalLeft : '—',
      ],
      [],
      [
        'Остаток на конец периода',
        finalDieselLeft !== null && finalPetrolLeft !== null && finalTotalLeft !== null
          ? `ДТ: ${round3(finalDieselLeft)} л; бензин: ${round3(finalPetrolLeft)} л; всего: ${finalTotalLeft} л`
          : 'нет данных',
      ],
    ]

    const dynamicsSheet = xlsx.utils.aoa_to_sheet(dynamicsRows)
    dynamicsSheet['!cols'] = [
      { wch: 30 },
      { wch: 13 },
      { wch: 17 },
      { wch: 15 },
      { wch: 19 },
      { wch: 9 },
      { wch: 21 },
      { wch: 24 },
      { wch: 24 },
    ]
    dynamicsSheet['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: dynamicsHeader.length - 1 } },
    ]
    xlsx.utils.book_append_sheet(workbook, dynamicsSheet, 'Динамика')
  }

  return workbook
}
