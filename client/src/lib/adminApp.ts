import { useSyncExternalStore } from 'react'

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
 * Reloads the admin. Call it only when staff choose Refresh, because a reload discards unsaved edits.
 * Safari reuses a screen file that failed to load unless the file is fetched again first.
 */
export async function refreshAdmin() {
  const files = document.querySelectorAll<HTMLLinkElement>('link[rel=modulepreload][as=script], link[rel=stylesheet]')
  await Promise.allSettled(Array.from(files, ({ href }) => fetch(href, { cache: 'no-cache', signal: AbortSignal.timeout(5000) })))
  location.reload()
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

  if (import.meta.env.PROD) {
    navigator.serviceWorker?.register('/admin-sw.js', { scope: '/admin' })
      .catch((error: unknown) => console.warn('Offline page unavailable:', error))
  }
}

/** Asks the server for the admin page. Records whether it answered and returns true if a deploy replaced this version. */
export async function checkServer() {
  const entry = /<script type="module"[^>]* src="([^"]+)"/
  const running = document.querySelector('script[type="module"][src]')?.getAttribute('src')
  let latest: string | undefined
  let answered = true
  try {
    // Requests on a dead connection can hang instead of failing.
    const response = await fetch('/admin', { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    if (response.ok) latest = entry.exec(await response.text())?.[1]
  } catch { answered = false }
  if (answered !== reachable) {
    reachable = answered
    listeners.forEach(notify => notify())
  }
  return !!latest && !!running && latest !== running
}
