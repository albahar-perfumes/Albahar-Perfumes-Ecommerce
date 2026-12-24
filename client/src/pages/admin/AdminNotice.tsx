import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useAuth } from '../../contexts/AuthContext'
import { checkServer, useOnline } from '../../lib/adminApp'

/** Warns when the screen may be out of date. Staff choose when to refresh, so unsaved edits stay. */
export function AdminNotice() {
  const { i18n } = useLingui()
  const { pathname } = useLocation()
  const { user } = useAuth()
  const online = useOnline()
  const [updated, setUpdated] = useState(false)

  // Opening another screen or signing in loads current data, so only this screen needs the reminder.
  const screen = `${user?.id} ${pathname}`
  const [offlineOn, setOfflineOn] = useState<string | null>(null)
  if (!online && offlineOn !== screen) setOfflineOn(screen)
  if (online && offlineOn !== null && offlineOn !== screen) setOfflineOn(null)

  useEffect(() => {
    // An installed app can stay open in the background across several deploys.
    function check() {
      if (document.visibilityState === 'visible') void checkServer().then(found => { if (found) setUpdated(true) })
    }
    check()
    // Nothing tells the page when a dead connection starts working again.
    const retry = online ? undefined : setInterval(check, 5000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    window.addEventListener('request-unanswered', check)
    return () => {
      clearInterval(retry)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
      window.removeEventListener('request-unanswered', check)
    }
  }, [pathname, online])

  const message = !online ? user ? i18n.t('You are offline. The information on this page may be out of date.') : i18n.t('No internet connection')
    : updated ? i18n.t('A new version of the admin is ready.')
      : offlineOn === screen && user ? i18n.t('You are back online. Refresh to see current information.') : ''

  return (
    <div data-admin-notice={message ? '' : undefined} className={message ? '[@media(min-height:40rem)]:sticky top-0 z-30 flex flex-wrap items-center gap-x-4 px-4 py-1 border-b border-border bg-surface-raised text-ink text-sm' : undefined}>
      <p role="status" className={message ? 'py-2' : undefined}>{message}</p>
      {message && online && <button type="button" onClick={() => location.reload()} className="min-h-11 min-w-11 font-semibold text-primary-text underline cursor-pointer">
        {i18n.t('Refresh')}
      </button>}
    </div>
  )
}
