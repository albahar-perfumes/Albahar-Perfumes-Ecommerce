import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { shopTexts } from '../../../server/lib/settingTexts'
import { fetchApi } from '../lib/api/core'
import { served } from '../lib/loadedProducts'
import { can } from '../lib/types'
import { useAuth } from './AuthContext'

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
  /** What the server sent to this account under its current permission. It can hold unfinished texts, so only admin screens may show it. */
  stored?: StoreSettings
  failed: boolean
  cashLimitRejected: boolean
  refreshCashLimit: () => void
  reload: () => void
  save: (changes: SettingsPatch) => Promise<void>
} | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }) {
  // Staff who edit the settings also receive texts that shoppers cannot see yet.
  // The same account can lose that permission, so an answer belongs to both.
  const { user } = useAuth()
  const account = user ? `${user.id}:${can(user, 'edit_store_settings')}` : undefined
  const [answer, setAnswer] = useState<{ data?: StoreSettings; account?: string }>({ data: served?.settings })
  // The tab keeps the last answer after a logout or a change of account until another answer arrives.
  const settings = useMemo(() => answer.data && shopTexts(answer.data), [answer])
  const stored = answer.account === account ? answer.data : undefined
  const [failed, setFailed] = useState(false)
  const [cashLimitRejected, setCashLimitRejected] = useState(false)
  const [revision, setRevision] = useState(0)
  const request = useRef(0)
  const owner = useRef(account)
  // The refusal can arrive while Checkout is unmounted. Only a later settings
  // request can make the cash limit usable again, even if a focus refresh races it.
  function refreshCashLimit() {
    request.current++
    setCashLimitRejected(true)
    setRevision(n => n + 1)
  }

  useEffect(() => {
    owner.current = account
    const ac = new AbortController()
    function load() {
      const current = ++request.current
      fetchApi<StoreSettings>('/settings', undefined, ac.signal).then(data => {
        if (current === request.current) { setAnswer({ data, account }); setFailed(false); setCashLimitRejected(false) }
      }).catch(() => { if (!ac.signal.aborted && current === request.current) setFailed(true) })
    }
    load()
    window.addEventListener('focus', load)
    return () => { ac.abort(); window.removeEventListener('focus', load) }
  }, [revision, account])

  async function save(changes: SettingsPatch) {
    const updated = await fetchApi<StoreSettings>('/admin/settings', { method: 'PATCH', body: JSON.stringify(changes) })
    // The account or its permission may have changed while this was on its way. A new request is already running.
    if (owner.current !== account) return
    request.current++
    setAnswer({ data: updated, account })
    setFailed(false)
  }
  return <SettingsContext.Provider value={{ settings, stored, failed, cashLimitRejected, refreshCashLimit, reload: () => setRevision(n => n + 1), save }}>{children}</SettingsContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSettings() {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('SettingsProvider missing')
  return ctx
}
