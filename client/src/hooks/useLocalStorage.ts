import { useEffect, useState } from "react"

export function useLocalStorage<T>(key: string, initialValue: T | (() => T), sync?: boolean) {
  const [value, setValue] = useState<T>(() => {
    try {
      const jsonValue = localStorage.getItem(key)
      if (jsonValue != null) return JSON.parse(jsonValue) as T
    } catch { /* Missing access or invalid JSON: use the in-memory default. */ }
    return typeof initialValue === 'function' ? (initialValue as () => T)() : initialValue
  })

  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)) } catch { console.warn('useLocalStorage: write failed (quota exceeded or private mode)') }
  }, [key, value])

  useEffect(() => {
    if (!sync) return
    function onStorage(e: StorageEvent) {
      if (e.key === key && e.newValue != null) {
        try {
          setValue(JSON.parse(e.newValue) as T)
        } catch { /* invalid JSON from another tab */ }
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [key, sync])

  return [value, setValue] as [typeof value, typeof setValue]
}
