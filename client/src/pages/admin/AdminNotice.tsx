import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useAuth } from '../../contexts/AuthContext'
import { checkServer, refreshAdmin, serverAnswered, useOnline } from '../../lib/adminApp'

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
    window.addEventListener('request-answered', serverAnswered)
    return () => {
      clearInterval(retry)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
      window.removeEventListener('request-unanswered', check)
      window.removeEventListener('request-answered', serverAnswered)
    }
  }, [pathname, online])

  const message = !online ? user ? i18n.t('Offline. This page may be out of date.') : i18n.t('No internet connection')
    : updated ? i18n.t('Update ready.')
      : offlineOn === screen && user ? i18n.t('Back online.') : ''

  const bar = useRef<HTMLDivElement>(null)
  const lastHeight = useRef(0)
  useLayoutEffect(() => {
    const element = bar.current
    if (!message || !element) {
      lastHeight.current = 0
      return
    }
    // Text size and language change the height. The stylesheet uses it to scroll focused fields clear of the notice.
    const style = document.documentElement.style
    style.setProperty('--admin-notice-height', `${element.offsetHeight}px`)
    let first = true
    const observer = new ResizeObserver(() => {
      const grown = element.offsetHeight - lastHeight.current
      lastHeight.current = element.offsetHeight
      style.setProperty('--admin-notice-height', `${element.offsetHeight}px`)
      // A new message of the same height covers nothing new. Later calls mean that the window changed, for example when staff rotate the phone.
      const replaced = first && !grown
      first = false
      if (replaced) return
      // The browser scrolls only when focus moves, so also clear the field already in use.
      const field = document.activeElement
      if (!field?.matches(':focus-visible') || field.contains(element) || element.contains(field) || field.closest('dialog, [role=dialog]')) return
      if (field instanceof HTMLElement && field.isContentEditable) {
        // In a long text, only the line with the cursor matters. The editor's toolbar and buttons cover more than the notice.
        const { focusNode, focusOffset } = getSelection()!
        if (!focusNode || !field.contains(focusNode)) return
        const range = document.createRange()
        range.setStart(focusNode, focusOffset)
        // A cursor in an empty line has no size.
        const node = focusNode.childNodes[focusOffset] ?? focusNode.lastChild ?? focusNode
        const line = range.getBoundingClientRect().height ? range : node instanceof Element ? node : node.parentElement!
        const padding = getComputedStyle(document.documentElement), { top, bottom } = line.getBoundingClientRect()
        const covered = parseFloat(padding.scrollPaddingTop), end = innerHeight - parseFloat(padding.scrollPaddingBottom)
        if (top < covered && bottom > 0) window.scrollBy({ top: top - covered, behavior: 'instant' })
        // The editor holds the text still, except at the top of the page. A line that was already out of view stays there.
        else if (window.scrollY <= 0 && top - grown < end) window.scrollBy({ top: Math.max(0, Math.min(grown, bottom - end, top - covered)), behavior: 'instant' })
        return
      }
      const notice = element.getBoundingClientRect(), { top, bottom } = field.getBoundingClientRect()
      if (top < notice.bottom && bottom > notice.top) window.scrollBy({ top: top - notice.bottom - 16, behavior: 'instant' })
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      style.removeProperty('--admin-notice-height')
    }
    // A new observer for each message runs after the editor's own, so the two never scroll for the same change.
  }, [message])

  return (
    <div ref={bar} className={message ? 'sticky top-0 z-30 flex flex-wrap items-center gap-x-4 px-4 py-1 border-b border-border bg-surface-raised text-ink text-sm' : undefined}>
      <p role="status" className={message ? 'py-2' : undefined}>{message}</p>
      {message && online && <button type="button" onClick={refreshAdmin} className="min-h-11 min-w-11 font-semibold text-primary-text underline cursor-pointer">
        {i18n.t('Refresh')}
      </button>}
    </div>
  )
}
