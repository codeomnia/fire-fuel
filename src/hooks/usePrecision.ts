import { useState, useEffect, useCallback } from 'react'

const STORAGE_KEY = 'fuel_precision_decimals'
const listeners = new Set<(decimals: number) => void>()

function readPrecision(): number {
  if (typeof window === 'undefined') return 2
  const saved = localStorage.getItem(STORAGE_KEY)
  return saved ? parseInt(saved, 10) : 2
}

function broadcast(decimals: number) {
  try {
    localStorage.setItem(STORAGE_KEY, String(decimals))
  } catch { /* приватный режим */ }
  listeners.forEach((fn) => fn(decimals))
}

export function usePrecision() {
  const [decimals, setDecimals] = useState<number>(readPrecision)

  useEffect(() => {
    // Все блоки страницы (шапка, форма выезда, таблица) показывают одну точность.
    listeners.add(setDecimals)
    setDecimals(readPrecision())
    return () => {
      listeners.delete(setDecimals)
    }
  }, [])

  const toggle = useCallback(() => {
    broadcast(readPrecision() === 2 ? 3 : 2)
  }, [])

  return { decimals, toggle }
}
