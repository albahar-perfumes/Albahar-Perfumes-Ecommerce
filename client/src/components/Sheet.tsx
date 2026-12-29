import { useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { i18n } from '@lingui/core'
import { useOnline } from '../lib/adminApp'
import { NotificationWaiting } from '../lib/adminPush'
import { ShopIcon } from './shop/ShopIcon'
import './sheet.css'

interface SheetProps {
  title: ReactNode
  onClose: () => void
  /** What Escape does. Closes the sheet when omitted. */
  onBack?: () => void
  /** Keeps the sheet open while a request is saving. */
  locked?: boolean
  children: ReactNode
}

/** Covers the page on a phone and opens beside it on a computer. */
export function Sheet({ title, onClose, onBack = onClose, locked = false, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const online = useOnline()
  const waiting = useContext(NotificationWaiting)
  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    heading.current?.focus()
    // Closing before React removes the dialog returns focus to the control that opened it.
    return () => {
      element?.close()
      // The sheet told staff to close it for the notification. WebKit ignores this focus until the page is measured.
      const notification = document.getElementById('open-notification')
      notification?.getBoundingClientRect()
      notification?.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog ref={dialog} aria-labelledby="sheet-title"
      className="admin-sheet open:flex flex-col fixed top-auto bottom-0 inset-x-0 m-0 w-full max-w-none h-[calc(100dvh-2.75rem)] max-h-none overflow-x-hidden overflow-y-auto overscroll-contain bg-bg text-ink backdrop:bg-black/60 md:top-0 md:start-auto md:h-dvh md:w-[32.5rem] [overflow-wrap:anywhere]"
      onKeyDown={event => {
        // A question on top of the sheet handles Escape itself.
        if (event.key === 'Escape' && (event.target as Element).closest('[role=dialog]')) event.preventDefault()
      }}
      onFocus={({ target }) => {
        // WebKit can leave a control partly hidden when both the sheet and its content scroll.
        if (target.matches(':focus-visible')) target.scrollIntoView({ block: 'nearest', behavior: 'instant' })
      }}
      onCancel={event => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        if (!locked) onBack()
      }}
      onClose={() => {
        // Browsers close the dialog without asking after a second Escape.
        if (!dialog.current || dialog.current.open) return
        if (locked) dialog.current.showModal()
        else onClose()
      }}>
      <div className="flex flex-none items-center gap-2 min-h-15 ps-4 pe-2 md:ps-6 border-b border-border">
        <h2 ref={heading} id="sheet-title" tabIndex={-1} className="flex-1 min-w-0 py-2 text-[min(1.5rem,11vw)] leading-tight font-display font-semibold lining-nums outline-none">{title}</h2>
        <button type="button" disabled={locked} onClick={onClose} aria-label={i18n.t('Close')}
          className="grid place-items-center size-11 flex-none cursor-pointer disabled:opacity-60"><ShopIcon name="close" /></button>
      </div>
      {/* The sheet covers the notice at the top of the page. */}
      <p role="status" className="flex-none px-4 md:px-6 py-2 bg-surface text-sm empty:sr-only">{!online && i18n.t('Offline. This page may be out of date.')}</p>
      <p role="status" className="flex-none px-4 md:px-6 py-2 bg-surface text-sm font-semibold empty:sr-only">{waiting && i18n.t('A notification is waiting. Close this to open it.')}</p>
      {/* With large text on a small phone, the title and notice leave little room. The whole sheet then scrolls. */}
      <div className="flex-1 min-h-56 overflow-y-auto overscroll-contain px-4 md:px-6 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">{children}</div>
    </dialog>
  )
}
