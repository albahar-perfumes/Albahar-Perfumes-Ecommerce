import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { fetchApi } from '../lib/api/core'
import { served } from '../lib/loadedProducts'

type Localized = { ar: string; en: string }
export interface StoreSettings {
  whatsapp: string
  phone: string
  email: string
  facebook: string
  instagram: string
  snapchat: string
  tiktok: string
  deliveryFee: number
  freeDeliveryThreshold: number | null
  cashOrderLimit: number
  returnDays: number
  homepageVideoEnabled: boolean
  popularSearches: Localized[]
  deliveryEstimate: Localized
  shipping: Localized
  returns: Localized
  announcement: Localized & { enabled: boolean; link: string }
}

export type SettingsPatch = {
  [Key in keyof StoreSettings]?: StoreSettings[Key] extends Localized ? Partial<StoreSettings[Key]> : StoreSettings[Key]
}

const SettingsContext = createContext<{
  settings?: StoreSettings
  failed: boolean
  cashLimitRejected: boolean
  refreshCashLimit: () => void
  reload: () => void
  save: (changes: SettingsPatch) => Promise<void>
} | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(served?.settings)
  const [failed, setFailed] = useState(false)
  const [cashLimitRejected, setCashLimitRejected] = useState(false)
  const [revision, setRevision] = useState(0)
  const request = useRef(0)
  // The refusal can arrive while Checkout is unmounted. Only a later settings
  // request can make the cash limit usable again, even if a focus refresh races it.
  function refreshCashLimit() {
    request.current++
    setCashLimitRejected(true)
    setRevision(n => n + 1)
  }

  useEffect(() => {
    const ac = new AbortController()
    function load() {
      const current = ++request.current
      fetchApi<StoreSettings>('/settings', undefined, ac.signal).then(data => {
        if (current === request.current) { setSettings(data); setFailed(false); setCashLimitRejected(false) }
      }).catch(() => { if (!ac.signal.aborted && current === request.current) setFailed(true) })
    }
    load()
    window.addEventListener('focus', load)
    return () => { ac.abort(); window.removeEventListener('focus', load) }
  }, [revision])

  async function save(changes: SettingsPatch) {
    const updated = await fetchApi<StoreSettings>('/admin/settings', { method: 'PATCH', body: JSON.stringify(changes) })
    request.current++
    setSettings(updated)
    setFailed(false)
  }
  return <SettingsContext.Provider value={{ settings, failed, cashLimitRejected, refreshCashLimit, reload: () => setRevision(n => n + 1), save }}>{children}</SettingsContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSettings() {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('SettingsProvider missing')
  return ctx
}
