import { createContext, useContext, useEffect, useCallback, useRef, type ReactNode } from 'react'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { i18n } from '@lingui/core'

type Locale = 'ar' | 'en'

interface LocaleContextValue {
  locale: Locale
  setLocale: (locale: Locale) => void
}

const LocaleContext = createContext<LocaleContextValue | null>(null)

function applyLocale(newLocale: Locale) {
  if (typeof document === 'undefined') return
  const html = document.documentElement
  html.lang = newLocale
  html.dir = newLocale === 'ar' ? 'rtl' : 'ltr'
  i18n.activate(newLocale)
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useLocalStorage<Locale>('locale', 'ar')

  const justSetRef = useRef(false)

  const wrappedSetLocale = useCallback((newLocale: Locale) => {
    applyLocale(newLocale)
    justSetRef.current = true
    setLocaleState(newLocale)
  }, [setLocaleState])

  useEffect(() => {
    if (justSetRef.current) {
      justSetRef.current = false
      return
    }
    applyLocale(locale)
  }, [locale])

  return (
    <LocaleContext.Provider value={{ locale, setLocale: wrappedSetLocale }}>
      {children}
    </LocaleContext.Provider>
  )
}

export function useLocale() {
  const ctx = useContext(LocaleContext)
  if (!ctx) throw new Error('useLocale must be used within LocaleProvider')
  return ctx
}
