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

export type DeliveryNumbers = Pick<StoreSettings, 'deliveryFee' | 'freeDeliveryThreshold' | 'cashOrderLimit' | 'returnDays'>

/** Send the originals of edited numbers and the search list so a stale form cannot overwrite another edit. */
export type SettingsPatch = {
  [Key in keyof StoreSettings]?: StoreSettings[Key] extends Localized ? Partial<StoreSettings[Key]>
    : StoreSettings[Key] extends Localized[] ? { from: StoreSettings[Key]; to: StoreSettings[Key] } : StoreSettings[Key]
} & { deliveryFrom?: Partial<DeliveryNumbers> }

const SLOW = 4000

const SettingsContext = createContext<{
  settings?: StoreSettings
  /** What the server sent to this account under its current permission. It can hold unfinished texts, so only admin screens may show it. */
  stored?: StoreSettings
  failed: boolean
  /** A refresh is still running, so the values may be out of date. */
  pending: boolean
  /** The running refresh has taken longer than staff should wait without a word. */
  slow: boolean
  cashLimitRejected: boolean
  estimateRejected: boolean
  refreshCheckout: (field: 'cashLimit' | 'estimate') => void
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
  const [pending, setPending] = useState(false)
  const [slow, setSlow] = useState(false)
  const [cashLimitRejected, setCashLimitRejected] = useState(false)
  const [estimateRejected, setEstimateRejected] = useState(false)
  const [revision, setRevision] = useState(0)
  const request = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  function settle() {
    clearTimeout(timer.current)
    timer.current = undefined
    setPending(false); setSlow(false)
  }
  const owner = useRef(account)
  // Invalidate an overlapping focus refresh before the effect starts the new request.
  function reload() {
    request.current++
    setPending(true)
    setRevision(n => n + 1)
  }
  // The refusal can arrive while Checkout is unmounted. Only a later settings
  // request can make a rejected value usable again, even if a focus refresh races it.
  function refreshCheckout(field: 'cashLimit' | 'estimate') {
    request.current++
    if (field === 'cashLimit') setCashLimitRejected(true)
    else setEstimateRejected(true)
    setRevision(n => n + 1)
  }

  useEffect(() => {
    owner.current = account
    const ac = new AbortController()
    function load() {
      const current = ++request.current
      setPending(true)
      // A newer request takes over the answer, but staff have waited since the first one.
      timer.current ??= setTimeout(() => setSlow(true), SLOW)
      fetchApi<StoreSettings>('/settings', undefined, ac.signal).then(data => {
        if (current === request.current) {
          setAnswer({ data, account }); setFailed(false); setCashLimitRejected(false); setEstimateRejected(false); settle()
        }
      }).catch(() => { if (!ac.signal.aborted && current === request.current) { setFailed(true); settle() } })
    }
    load()
    window.addEventListener('focus', load)
    return () => { ac.abort(); window.removeEventListener('focus', load) }
  }, [revision, account])

  async function save(changes: SettingsPatch) {
    const started = request.current
    const updated = await fetchApi<StoreSettings>('/admin/settings', { method: 'PATCH', body: JSON.stringify(changes) })
    // The account or its permission may have changed while this was on its way. A new request is already running.
    if (owner.current !== account) return
    setAnswer({ data: updated, account })
    // A refresh started after this save, so nobody knows which answer is newer. Read again, and keep any warning until then.
    if (request.current !== started) { setPending(true); return setRevision(n => n + 1) }
    request.current++
    setFailed(false); settle()
  }
  return <SettingsContext.Provider value={{ settings, stored, failed, pending, slow, cashLimitRejected, estimateRejected, refreshCheckout, reload, save }}>{children}</SettingsContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSettings() {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('SettingsProvider missing')
  return ctx
}
