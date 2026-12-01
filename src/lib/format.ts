export function money(n: number | null | undefined): string {
  const v = Number(n ?? 0)
  return v.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
}

export function km(n: number | null | undefined): string {
  const v = Number(n ?? 0)
  return v.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
}

export function toNum(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
