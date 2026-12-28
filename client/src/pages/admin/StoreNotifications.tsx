import { useId, useState } from 'react'
import { useLingui } from '@lingui/react'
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
  const { data: device } = useAdminFetch(signal => readPush(locale, signal), [locale])
  const [changed, setChanged] = useState<PushState>()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!device) return null
  const state = changed ?? device.state

  async function toggle() {
    if (saving || !device || (state !== 'on' && state !== 'off')) return
    setSaving(true); setFailed(false)
    try {
      if (state === 'on') {
        await turnOffPush()
        setChanged('off')
      } else setChanged(await turnOnPush(device.key, locale))
    } catch { setFailed(true) } finally { setSaving(false) }
  }

  const text = {
    on: i18n.t('Notifications are on for this device.'),
    off: i18n.t('Turn on notifications for this device only. You get a notification when an order is confirmed, a delivery fails or the Armada wallet balance is low.'),
    blocked: i18n.t('Notifications are blocked. Allow notifications for this site in your browser or phone settings.'),
    unsupported: i18n.t('This browser does not support notifications. Open the admin in another browser.'),
    iphone: i18n.t('On iPhone, notifications work only in the app. Add Al Bahar to your Home Screen, then open it there and turn on notifications.'),
  }[state]
  const available = state !== 'unsupported' && state !== 'iphone'
  const title = <span className="flex-1 min-w-0 font-semibold">{i18n.t('Store notifications')}</span>

  return <div className="py-3.5">
    {/* The help below can change height. The switch stays in this row so it never moves while staff use it. */}
    {available ? <label className="flex items-center gap-2.5 min-h-11">
      {title}
      {/* Disabling the switch would move keyboard focus away when the browser blocks notifications. */}
      <input type="checkbox" role="switch" className={`admin-switch ${state === 'blocked' ? 'opacity-50 cursor-default' : ''}`} checked={state === 'on'}
        aria-describedby={help} aria-disabled={saving || state === 'blocked' || undefined} onChange={() => void toggle()} />
    </label> : <div className="flex items-center gap-2.5 min-h-11">
      {title}
      <span className="text-sm font-semibold text-ink-muted whitespace-nowrap">{i18n.t('Unavailable')}</span>
    </div>}
    <p id={help} className="mt-0.5 text-sm text-ink-muted">{text}</p>
    {failed && <p role="alert" className="mt-1 text-sm text-destructive">{i18n.t('Could not save. Check your connection and try again.')}</p>}
    {state === 'iphone' && <InstallApp className="admin-button admin-go w-full md:w-auto mt-3" />}
  </div>
}
