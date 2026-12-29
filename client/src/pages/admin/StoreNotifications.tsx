import { useEffect, useId, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../components/Button'
import { useLocale } from '../../contexts/LocaleContext'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { readPush, turnOffPush, turnOnPush, type PushState } from '../../lib/adminPush'
import { InstallApp } from './InstallApp'

/** Turns store notifications on or off for this device only. Hidden when the server cannot send them. */
export function StoreNotifications() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const help = useId()
  // Reading again after a language change also changes the language of the notifications.
  const [retrying, setRetrying] = useState(false)
  const { data: device, error, refresh, refreshFailed } = useAdminFetch(signal => readPush(locale, signal).catch((error: unknown) => {
    if (signal.aborted) throw error
    setRetrying(false)
    // The browser's own lookup can fail with an AbortError, which useAdminFetch ignores. The old state would then stay.
    throw new Error('Unknown state', { cause: error })
  }), [locale])
  const [changed, setChanged] = useState<PushState>()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState<PushState>()
  // The next answer from the server replaces what this screen changed.
  const [read, setRead] = useState(device)
  if (read !== device) { setRead(device); setChanged(undefined) }
  useEffect(() => {
    // Staff can change this in another tab or in the phone's settings.
    const back = () => { if (document.visibilityState === 'visible') refresh() }
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => {
      window.removeEventListener('focus', back)
      document.removeEventListener('visibilitychange', back)
    }
  }, [refresh])
  // After a failed read, the last known state may be wrong, so Retry replaces the switch.
  const unknown = !saving && (!!error || refreshFailed)
  const setting = useRef<HTMLDivElement>(null), focused = useRef(false)
  useEffect(() => {
    // The switch and Retry replace each other. The new one takes over keyboard focus.
    if (focused.current && document.activeElement === document.body) setting.current?.querySelector<HTMLElement>('input, button')?.focus()
  }, [unknown])
  if (!device && !unknown) return null
  const state = changed ?? device?.state

  async function toggle() {
    if (saving || !device || (state !== 'on' && state !== 'off')) return
    setSaving(true); setFailed(undefined)
    try {
      if (state === 'on') {
        await turnOffPush()
        setChanged('off')
      } else setChanged(await turnOnPush(device.key, locale))
    } catch { setFailed(state) } finally {
      setSaving(false)
      // The server can have saved the change even when its answer was lost.
      refresh()
    }
  }

  const off = i18n.t('Turn on notifications for this device only. You get a notification when an order is confirmed, a delivery fails or the Armada wallet balance is low.')
  const text = state && {
    on: i18n.t('Notifications are on for this device.'),
    off,
    blocked: i18n.t('Notifications are blocked. Allow notifications for this site in your browser or phone settings.'),
    unsupported: i18n.t('This browser does not support notifications. Open the admin in another browser.'),
    iphone: i18n.t('On iPhone, notifications work only in the app. Add Al Bahar to your Home Screen, then open it there and turn on notifications.'),
  }[state]
  const available = state !== 'unsupported' && state !== 'iphone'

  const title = <span className="flex-1 min-w-0 font-semibold">{i18n.t('Store notifications')}</span>
  const problem = failed && (unknown || failed === state) ? i18n.t('Could not save. Check your connection and try again.')
    : unknown && i18n.t('Failed to load data')

  // React sends no blur event for a control that it removes, so this still knows that the control had focus.
  return <div ref={setting} className="py-3.5" onFocus={() => { focused.current = true }} onBlur={() => { focused.current = false }}>
    {unknown ? <div className="flex items-center gap-2.5 min-h-11">
      {title}
      {/* WebKit does not focus a clicked button, so the switch would not get keyboard focus afterwards. */}
      <Button variant="ghost" className="min-h-11 underline" onClick={event => { event.currentTarget.focus(); setFailed(undefined); setRetrying(true); refresh() }}>{i18n.t('Retry')}</Button>
    </div> : available ? <label className="flex items-center gap-2.5 min-h-11">
      {title}
      {/* Disabling the switch would move keyboard focus away when the browser blocks notifications. WebKit does not focus a clicked switch either. */}
      <input type="checkbox" role="switch" className={`admin-switch ${state === 'blocked' ? 'opacity-50 cursor-default' : ''}`} checked={state === 'on'}
        aria-describedby={help} aria-disabled={saving || state === 'blocked' || undefined} onChange={event => { event.currentTarget.focus(); void toggle() }} />
    </label> : <div className="flex items-center gap-2.5 min-h-11">
      {title}
      <span className="text-sm font-semibold text-ink-muted whitespace-nowrap">{i18n.t('Unavailable')}</span>
    </div>}
    <div className="grid mt-0.5 text-sm text-ink-muted *:[grid-area:1/1]">
      {/* Keeps room for the longest text. At the end of the page, shorter text would scroll the page and move the switch. */}
      {available && <p className="invisible">{off}</p>}
      <div id={help}>{unknown && retrying ? <p role="status">{i18n.t('Loading...')}</p>
        : problem ? <p role="alert" className="text-destructive">{problem}</p> : text}</div>
    </div>
    {!unknown && state === 'iphone' && <InstallApp className="admin-button admin-go w-full md:w-auto mt-3" />}
  </div>
}
