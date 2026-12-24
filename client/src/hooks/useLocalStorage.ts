import { useEffect, useRef, useState } from "react"

export function useLocalStorage<T>(key: string, initialValue: T | (() => T), sync?: boolean, { writeInitial = true } = {}) {
  const [value, setValue] = useState<T>(() => {
    try {
      const jsonValue = localStorage.getItem(key)
      if (jsonValue != null) return JSON.parse(jsonValue) as T
    } catch { /* Missing access or invalid JSON: use the in-memory default. */ }
    return typeof initialValue === 'function' ? (initialValue as () => T)() : initialValue
  })

  // Reading a saved value on mount (including a payment return) isn't an edit.
  const previous = useRef(value)
  useEffect(() => {
    if (!writeInitial && Object.is(previous.current, value)) return
    previous.current = value
    try { localStorage.setItem(key, JSON.stringify(value)) } catch { console.warn('useLocalStorage: write failed (quota exceeded or private mode)') }
  }, [key, value, writeInitial])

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
