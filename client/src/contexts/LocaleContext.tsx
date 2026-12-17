import { createContext, useContext, useEffect, useCallback, useState, type ReactNode } from 'react'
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
  const [locale, setLocaleState] = useState<Locale>(() => i18n.locale === 'en' ? 'en' : 'ar')

  const wrappedSetLocale = useCallback((newLocale: Locale) => {
    applyLocale(newLocale)
    setLocaleState(newLocale)
  }, [setLocaleState])

  useEffect(() => {
    try { localStorage.setItem('locale', JSON.stringify(locale)) } catch { /* Storage is optional. */ }
  }, [locale])

  return (
    <LocaleContext.Provider value={{ locale, setLocale: wrappedSetLocale }}>
      {children}
    </LocaleContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useLocale() {
  const ctx = useContext(LocaleContext)
  if (!ctx) throw new Error('useLocale must be used within LocaleProvider')
  return ctx
}
