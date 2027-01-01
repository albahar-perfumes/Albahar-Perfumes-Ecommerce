import { createContext, useContext, useEffect, useCallback, useRef, useState, type ReactNode } from 'react'
import { matchRoutes } from 'react-router-dom'
import { i18n } from '@lingui/core'
import { loadCatalogue } from '../lib/catalogues'
import { hasPendingSubmission } from '../lib/api/checkout'

type Locale = 'ar' | 'en'

interface LocaleContextValue {
  locale: Locale
  setLocale: (locale: Locale) => void
}

const LocaleContext = createContext<LocaleContextValue | null>(null)

function saveLocale(locale: Locale) {
  try { localStorage.setItem('locale', JSON.stringify(locale)) } catch { /* Storage is optional. */ }
}

function applyLocale(newLocale: Locale) {
  if (typeof document === 'undefined') return
  const html = document.documentElement
  html.lang = newLocale
  html.dir = newLocale === 'ar' ? 'rtl' : 'ltr'
  i18n.activate(newLocale)
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => i18n.locale === 'en' ? 'en' : 'ar')

  const wanted = useRef(locale)
  const wrappedSetLocale = useCallback(async (newLocale: Locale) => {
    wanted.current = newLocale
    try {
      await loadCatalogue(newLocale)
    } catch {
      if (wanted.current !== newLocale) return
      wanted.current = i18n.locale as Locale
      // A refresh could hide the answer to an order or stop the way to the payment page, and the shopper could order twice.
      if (matchRoutes([{ path: '/checkout' }], location.pathname) || hasPendingSubmission()) return
      // The connection dropped, or a deploy replaced the file. A new page opens in the chosen language.
      if (!confirm(i18n.t('Could not change the language. Refresh the page?'))) return
      saveLocale(newLocale)
      return location.reload()
    }
    // The shopper changed their mind while the texts loaded.
    if (wanted.current !== newLocale) return
    applyLocale(newLocale)
    setLocaleState(newLocale)
  }, [setLocaleState])

  useEffect(() => saveLocale(locale), [locale])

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
