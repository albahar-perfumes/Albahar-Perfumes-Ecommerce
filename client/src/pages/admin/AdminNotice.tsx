import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useAuth } from '../../contexts/AuthContext'
import { checkServer, refreshAdmin, serverAnswered, useOnline } from '../../lib/adminApp'

interface AdminNoticeProps {
  /** Identifies the last notification that staff tapped but have not opened. */
  waiting?: string
  openNotification: () => void
}

/** Warns when the screen may be out of date and offers a tapped notification. Staff choose when to refresh or open it, so unsaved edits stay. */
export function AdminNotice({ waiting, openNotification }: AdminNoticeProps) {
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
  const shown = !!message || !!waiting
  // The height of the notice and where the page was before the notice last changed.
  const last = useRef({ height: 0, scrolled: 0 })
  useEffect(() => {
    // A browser that keeps the page still can report that scroll before the new height is handled below.
    const record = () => { if (bar.current?.offsetHeight === last.current.height) last.current.scrolled = window.scrollY }
    record()
    window.addEventListener('scroll', record, { passive: true })
    return () => window.removeEventListener('scroll', record)
  }, [])
  useLayoutEffect(() => {
    const element = bar.current
    if (!shown || !element) return
    // Text size and language change the height. The stylesheet uses it to scroll focused fields clear of the notice.
    const style = document.documentElement.style
    style.setProperty('--admin-notice-height', `${element.offsetHeight}px`)
    const observer = new ResizeObserver(() => {
      // Most browsers scroll to keep the page still while the notice grows. Safari does not, and no browser does at the top of the page.
      const height = element.offsetHeight, moved = height - last.current.height - (window.scrollY - last.current.scrolled)
      last.current = { height, scrolled: window.scrollY }
      style.setProperty('--admin-notice-height', `${height}px`)
      // The browser scrolls only when focus moves, so also clear the field already in use.
      const field = document.activeElement
      if (!field?.matches(':focus-visible') || field.contains(element) || element.contains(field) || field.closest('dialog, [role=dialog]')) return
      if (field instanceof HTMLElement && field.isContentEditable) {
        // In a long text, only the line with the cursor matters. The editor's toolbar covers more than the notice.
        const { focusNode, focusOffset } = getSelection()!
        if (!focusNode || !field.contains(focusNode)) return
        const range = document.createRange()
        range.setStart(focusNode, focusOffset)
        // A cursor in an empty line has no size.
        const node = focusNode.childNodes[focusOffset] ?? focusNode.lastChild ?? focusNode
        const line = range.getBoundingClientRect().height ? range : node instanceof Element ? node : node.parentElement!
        const covered = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop), { top, bottom } = line.getBoundingClientRect()
        if (top < covered && bottom > 0) window.scrollBy({ top: top - covered, behavior: 'instant' })
        return
      }
      const notice = element.getBoundingClientRect(), { top, bottom } = field.getBoundingClientRect()
      if (top < notice.bottom && bottom > notice.top) return window.scrollBy({ top: top - notice.bottom - 16, behavior: 'instant' })
      // Bring back a field that moved below the screen, or behind what covers its end.
      const covers = [...document.querySelectorAll('.admin-tabs, .cookie-strip')].map(cover => cover.getBoundingClientRect())
      const end = Math.min(innerHeight, ...covers.filter(cover => cover.height).map(cover => cover.top))
      if (bottom > end && top - moved < end) window.scrollBy({ top: Math.max(0, Math.min(moved, bottom - end, top - notice.bottom - 16)), behavior: 'instant' })
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      last.current = { height: 0, scrolled: window.scrollY }
      style.removeProperty('--admin-notice-height')
    }
  }, [shown])

  const notification = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // Staff keep the field they are in. A sheet moves focus to this button when it closes.
    if (waiting && document.activeElement === document.body && !document.querySelector('dialog[open], [role=dialog]')) notification.current?.focus({ preventScroll: true })
  }, [waiting])

  return (
    <div ref={bar} className={shown ? `sticky top-0 z-30 flex flex-wrap items-center px-4 py-1 border-b border-border bg-surface-raised text-ink text-sm${message ? ' gap-x-4' : ''}` : undefined}>
      <p role="status" className={message ? 'py-2' : undefined}>{message}</p>
      {message && online && <button type="button" onClick={refreshAdmin} className="min-h-11 min-w-11 font-semibold text-primary-text underline cursor-pointer">
        {i18n.t('Refresh')}
      </button>}
      <div role="status" className={waiting ? 'grow md:grow-0 py-1' : undefined}>
        {waiting && <button ref={notification} id="open-notification" type="button" onClick={openNotification} className="admin-button admin-go w-full">{i18n.t('Open notification')}</button>}
      </div>
    </div>
  )
}
