import { useState, useEffect, useCallback } from 'react'

const STORAGE_KEY = 'fuel_precision_decimals'

export type PrecisionMode = 2 | 3 | 'auto'

export function usePrecision() {
  const [mode, setMode] = useState<PrecisionMode>(() => {
    if (typeof window === 'undefined') return 3
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'auto') return 'auto'
    const n = parseInt(saved, 10)
    return (n === 2 || n === 3) ? n : 3
  })

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, String(mode))
  }, [mode])

  const cycle = useCallback(() => {
    setMode((m) => {
      if (m === 2) return 3
      if (m === 3) return 'auto'
      return 2
    })
  }, [])

  const decimals = mode === 'auto' ? undefined : mode

  const fmt = (v: number | null | undefined, d?: number) => {
    const n = Number(v ?? 0)
    if (d !== undefined) {
      return n.toLocaleString('ru-RU', {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      })
    }
    if (mode === 'auto') {
      // Показывать все значащие знаки, до 6
      return n.toLocaleString('ru-RU', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 6,
      })
    }
    return n.toLocaleString('ru-RU', {
      minimumFractionDigits: mode,
      maximumFractionDigits: mode,
    })
  }

  const label = mode === 2 ? '0.00' : mode === 3 ? '0.000' : 'auto'

  return { decimals, mode, cycle, fmt, label }
}
