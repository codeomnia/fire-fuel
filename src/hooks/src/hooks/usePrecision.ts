import { useState, useEffect, useCallback } from 'react'

const STORAGE_KEY = 'fuel_precision_decimals'

export function usePrecision() {
  const [decimals, setDecimals] = useState<number>(() => {
    if (typeof window === 'undefined') return 2
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved ? parseInt(saved, 10) : 2
  })

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, String(decimals))
  }, [decimals])

  const toggle = useCallback(() => {
    setDecimals((d) => (d === 2 ? 3 : 2))
  }, [])

  return { decimals, toggle }
}
