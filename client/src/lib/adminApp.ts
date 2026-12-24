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

  // A deploy removes the previous screens' files. Load the new version, or the offline page.
  window.addEventListener('vite:preloadError', () => {
    if (!navigator.onLine && !navigator.serviceWorker?.controller) return
    try {
      const key = 'admin-reloaded-at'
      if (Date.now() - Number(sessionStorage.getItem(key)) < 10_000) return
      sessionStorage.setItem(key, String(Date.now()))
    } catch { return }
    location.reload()
  })

  if (import.meta.env.PROD) {
    navigator.serviceWorker?.register('/admin-sw.js', { scope: '/admin' })
      .catch((error: unknown) => console.warn('Offline page unavailable:', error))
  }
}

/** Compares the running entry file with the one the server sends now. */
export async function hasNewVersion() {
  const entry = /<script type="module"[^>]* src="([^"]+)"/
  const running = document.querySelector('script[type="module"][src]')?.getAttribute('src')
  const response = await fetch('/admin', { cache: 'no-store' })
  const latest = response.ok && entry.exec(await response.text())?.[1]
  return !!latest && !!running && latest !== running
}
