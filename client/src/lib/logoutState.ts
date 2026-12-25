import { useSyncExternalStore } from 'react'

// Only the server can clear the HttpOnly login cookie. Keep this flag until the server confirms logout.
const KEY = 'logout-unfinished'
// Use memory only when storage is blocked. Another tab may have finished logging out and signed someone else in.
let fallback = false
// Changes with every logout request, so a login can tell whether one came after it.
export const LATEST_KEY = 'latest-logout'
let latestFallback: string | null = null
const listeners = new Set<() => void>()

export function logoutUnfinished() {
  try { return fallback || localStorage.getItem(KEY) !== null } catch { return fallback }
}

export function latestLogout() {
  try { return latestFallback ?? localStorage.getItem(LATEST_KEY) } catch { return latestFallback }
}

export function setLogoutUnfinished(value: boolean) {
  fallback = false
  const id = `${Date.now()} ${Math.random()}`
  try {
    if (value) {
      // Other tabs end their session when they see the marker. The flag must already keep them on their page.
      localStorage.setItem(KEY, '1')
      localStorage.setItem(LATEST_KEY, id)
    } else localStorage.removeItem(KEY)
  } catch {
    fallback = value
    if (value) latestFallback = id
  }
  listeners.forEach(notify => notify())
}

export function subscribeLogout(notify: () => void) {
  listeners.add(notify)
  window.addEventListener('storage', notify)
  return () => {
    listeners.delete(notify)
    window.removeEventListener('storage', notify)
  }
}

export function useLogoutUnfinished() {
  return useSyncExternalStore(subscribeLogout, logoutUnfinished)
}

/** Run one login or logout at a time across tabs so a late logout response cannot clear the next user's cookie. */
export function changeSession<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  return navigator.locks ? navigator.locks.request('session', { signal }, run) : run()
}
