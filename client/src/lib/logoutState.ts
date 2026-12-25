import { useSyncExternalStore } from 'react'

// Only the server can clear the HttpOnly login cookie. Keep this flag until the server confirms logout.
const KEY = 'logout-unfinished'
// Use memory only when storage is blocked. Another tab may have finished logging out and signed someone else in.
let fallback = false
const listeners = new Set<() => void>()

export function logoutUnfinished() {
  try { return fallback || localStorage.getItem(KEY) !== null } catch { return fallback }
}

export function setLogoutUnfinished(value: boolean) {
  fallback = false
  try {
    if (value) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
  } catch { fallback = value }
  listeners.forEach(notify => notify())
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  window.addEventListener('storage', notify)
  return () => {
    listeners.delete(notify)
    window.removeEventListener('storage', notify)
  }
}

export function useLogoutUnfinished() {
  return useSyncExternalStore(subscribe, logoutUnfinished)
}

/** Run one login or logout at a time across tabs so a late logout response cannot clear the next user's cookie. */
export function changeSession<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  return navigator.locks ? navigator.locks.request('session', { signal }, run) : run()
}
