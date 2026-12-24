import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useAuth } from '../../contexts/AuthContext'
import { hasNewVersion, useOnline } from '../../lib/adminApp'

/** Warns when the screen may be out of date. Staff choose when to refresh, so unsaved edits stay. */
export function AdminNotice() {
  const { i18n } = useLingui()
  const { pathname } = useLocation()
  const { user } = useAuth()
  const online = useOnline()
  const [updated, setUpdated] = useState(false)
  // Opening another screen loads current data, so only this one needs the reminder.
  const [reconnected, setReconnected] = useState(false)

  useEffect(() => {
    const reconnect = () => setReconnected(true)
    window.addEventListener('online', reconnect)
    return () => {
      window.removeEventListener('online', reconnect)
      setReconnected(false)
    }
  }, [pathname])

  useEffect(() => {
    // An installed app can stay open in the background across several deploys.
    function check() {
      if (document.visibilityState !== 'visible') return
      hasNewVersion().then(found => { if (found) setUpdated(true) }, () => { /* Check again on the next return. */ })
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [pathname])

  const message = !online ? user ? i18n.t('You are offline. The information on this page may be out of date.') : i18n.t('No internet connection')
    : updated ? i18n.t('A new version of the admin is ready.')
      : reconnected && user ? i18n.t('You are back online. Refresh to see current information.') : ''

  return (
    <div className={message ? 'sticky top-0 z-30 flex flex-wrap items-center gap-x-4 px-4 py-1 border-b border-border bg-surface-raised text-ink text-sm' : undefined}>
      <p role="status" className={message ? 'py-2' : undefined}>{message}</p>
      {message && online && <button type="button" onClick={() => location.reload()} className="min-h-11 min-w-11 font-semibold text-primary-text underline cursor-pointer">
        {i18n.t('Refresh')}
      </button>}
    </div>
  )
}
