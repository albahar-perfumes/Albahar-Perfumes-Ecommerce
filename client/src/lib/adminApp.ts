import { useSyncExternalStore } from 'react'
import { i18n } from '@lingui/core'

// Chromium only, so it is missing from the DOM types.
interface InstallPromptEvent extends Event {
  prompt: () => Promise<unknown>
}

let installPrompt: InstallPromptEvent | null = null
const listeners = new Set<() => void>()

function setInstallPrompt(next: InstallPromptEvent | null) {
  installPrompt = next
  listeners.forEach(notify => notify())
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}

/** Opens the browser's own install prompt, or null when the browser has none to offer. */
export function useInstallPrompt() {
  const event = useSyncExternalStore(subscribe, () => installPrompt)
  return event && (() => {
    // Each event can open the prompt once.
    setInstallPrompt(null)
    void event.prompt()
  })
}

// A phone can stay on Wi-Fi that has no internet, so navigator.onLine alone is not enough.
let reachable = true
// Checks can finish out of order. Ignore an older check if a newer one has already finished.
let started = 0
let settled = 0

function setReachable(check: number, answered: boolean) {
  if (check < settled) return
  settled = check
  if (answered === reachable) return
  reachable = answered
  listeners.forEach(notify => notify())
}

/** Call when a response confirms the server is reachable. Ignore any checks still in progress. */
export function serverAnswered() {
  setReachable(++started, true)
}

function subscribeConnection(notify: () => void) {
  const stop = subscribe(notify)
  window.addEventListener('online', notify)
  window.addEventListener('offline', notify)
  return () => {
    stop()
    window.removeEventListener('online', notify)
    window.removeEventListener('offline', notify)
  }
}

export function useOnline() {
  return useSyncExternalStore(subscribeConnection, () => navigator.onLine && reachable)
}

/**
 * Safari reuses a screen file that failed to load, even after a reload, unless the file is fetched again.
 * Runs in the background, so Refresh never has to wait for it.
 */
export function refetchScreenFiles() {
  const files = document.querySelectorAll<HTMLLinkElement>('link[rel=modulepreload][as=script], link[rel=stylesheet]')
  files.forEach(({ href }) => { fetch(href, { cache: 'no-cache' }).catch(() => { /* Still offline. */ }) })
}

// Back can replace a pending reload, so reload the screen it leads to. The router must not see it, or an editor with
// unsaved changes opens its own dialog above the Refresh one. Chromium runs these listeners in the order they were
// added, so add this one while the module loads, before the router starts.
window.addEventListener('popstate', event => {
  if (!document.getElementById('admin-refreshing')) return
  event.stopImmediatePropagation()
  // A pending WhatsApp draft must still close when staff leave Orders.
  window.dispatchEvent(new Event('back-during-refresh'))
  location.reload()
})

type PopHandler = (event: PopStateEvent) => boolean
let popHandler: PopHandler | undefined
window.addEventListener('popstate', event => { if (popHandler?.(event)) event.stopImmediatePropagation() })

/** Lets a screen see a move through the history before the router does, for the same reason. The router never sees a move for which `handle` returns true. */
export function beforeRouter(handle: PopHandler) {
  popHandler = handle
  return () => { if (popHandler === handle) popHandler = undefined }
}

// The old page stays open if staff stop the reload or the server sends a download.
const RELOAD_WAIT = 15_000

/** The editors object to this event while they hold unsaved changes. */
export function hasUnsavedChanges() {
  return !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
}

/**
 * Reloads the admin when staff choose Refresh. A modal dialog blocks the page until the new one arrives, so
 * staff cannot make an edit that the reload would discard. There is no way to cancel: browsers drop requests
 * that are still saving when a reload starts or stops, so on the old page staff could send the same order twice.
 * After 15 seconds, staff can retry the refresh. The old page stays blocked.
 */
export function refreshAdmin() {
  if (document.getElementById('admin-refreshing')) return
  // Ask before blocking the page.
  if (hasUnsavedChanges() && !confirm(i18n.t('Refresh the page? Unsaved changes will be lost.'))) return

  const dialog = document.createElement('dialog')
  dialog.id = 'admin-refreshing'
  dialog.tabIndex = -1
  dialog.className = 'm-auto rounded-lg bg-surface-raised px-[min(2rem,6vw)] py-6 text-center text-ink outline-none backdrop:bg-black/50'
  const message = document.createElement('p')
  message.setAttribute('role', 'status')
  const retry = document.createElement('button')
  retry.type = 'button'
  retry.className = 'mt-4 min-h-11 min-w-11 rounded-md bg-primary-button px-[min(2rem,6vw)] py-2 text-white cursor-pointer'
  retry.textContent = i18n.t('Refresh Page')
  retry.addEventListener('click', reload)
  dialog.append(message, retry)
  dialog.addEventListener('close', () => dialog.showModal())
  window.addEventListener('keydown', event => {
    // Editor shortcuts such as Ctrl+S listen on the document, outside the dialog.
    event.stopImmediatePropagation()
    // Escape would also stop the reload.
    if (event.key === 'Escape') event.preventDefault()
  }, { capture: true })
  // Reload if staff leave and then return to this page.
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })
  document.body.append(dialog)

  function reload() {
    message.textContent = i18n.t('Refreshing the page...')
    dialog.setAttribute('aria-label', message.textContent)
    retry.hidden = true
    if (!dialog.open) dialog.showModal()
    dialog.focus()
    setTimeout(() => {
      message.textContent = i18n.t("The page hasn't refreshed.")
      dialog.setAttribute('aria-label', message.textContent)
      retry.hidden = false
      retry.focus()
    }, RELOAD_WAIT)
    location.reload()
  }
  reload()
}

/** True when the admin was opened from its home screen icon. */
export function isInstalledApp() {
  return matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && navigator.standalone === true)
}

/** Call once per admin document, before the browser can offer the install prompt. */
export function startAdminApp() {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    setInstallPrompt(event as InstallPromptEvent)
  })

  // refreshAdmin already asked about unsaved changes. Chromium runs these listeners in the order they were
  // added, so this one must come before the editors' own.
  window.addEventListener('beforeunload', event => {
    if (document.getElementById('admin-refreshing')) event.stopImmediatePropagation()
  })

  if (import.meta.env.PROD) {
    navigator.serviceWorker?.register('/admin-sw.js', { scope: '/admin' })
      .catch((error: unknown) => console.warn('Offline page unavailable:', error))
  }
}

/** Asks the server for the admin page. Records whether it answered and returns true if a deploy replaced this version. */
export async function checkServer() {
  const entry = /<script type="module"[^>]* src="([^"]+)"/
  const running = document.querySelector('script[type="module"][src]')?.getAttribute('src')
  const check = ++started
  let latest: string | undefined
  let answered = true
  try {
    // Requests on a dead connection can hang instead of failing.
    const response = await fetch('/admin', { cache: 'no-store', signal: AbortSignal.timeout(8_000) })
    if (response.ok) latest = entry.exec(await response.text())?.[1]
  } catch { answered = false }
  setReachable(check, answered)
  return !!latest && !!running && latest !== running
}
