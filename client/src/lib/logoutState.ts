import { useSyncExternalStore } from 'react'
import { withLock } from './locks'

// Only the server can clear the HttpOnly login cookie. Keep this flag until the server confirms logout.
const KEY = 'logout-unfinished'
// Use memory only when storage is blocked. Another tab may have finished logging out and signed someone else in.
let fallback = false
// Changes with every logout request, so a login can tell whether one came after it.
export const LATEST_KEY = 'latest-logout'
let latestFallback: string | null = null
const listeners = new Set<() => void>()
// Tabs with full or blocked storage cannot share logins or logout markers, so both are also announced here.
type Announcement = { logout: string } | { login: number; at: number }
const CHANNEL = 'session'
let channel: BroadcastChannel | null = null
const reasons = new Set<unknown>()
let latestLogin: { login: number; at: number } | null = null

/**
 * Listens for other tabs while a login is on its way, or while this tab has one it could not store.
 * An open channel can stop Back from restoring a page, so close it when no reason is left.
 */
export function hearSessions(reason: unknown, listen: boolean) {
  if (listen) reasons.add(reason)
  else reasons.delete(reason)
  if (!reasons.size) {
    channel?.close()
    channel = null
  } else if (!channel) {
    try { channel = new BroadcastChannel(CHANNEL) } catch { return }
    channel.onmessage = ({ data }: MessageEvent<Announcement>) => {
      if ('login' in data) latestLogin = data
      else if (requestedAt(data.logout) > requestedAt(latestLogout())) latestFallback = data.logout
      listeners.forEach(notify => notify())
      window.dispatchEvent(new Event('session-announced'))
    }
  }
}

/** Whether the browser let this tab send the message. */
function announce(message: Announcement) {
  try {
    const sender = channel ?? new BroadcastChannel(CHANNEL)
    sender.postMessage(message)
    if (sender !== channel) sender.close()
    return true
  } catch { return false /* Tabs that can read storage still see the change. */ }
}

export function announceLogin(userId: number) {
  announce({ login: userId, at: Date.now() })
}

/** Whether another shopper has logged in from another tab since this time. */
export function replacedSince(userId: number, at: number) {
  return !!latestLogin && latestLogin.login !== userId && latestLogin.at > at
}

// Logout markers start with the time of the logout.
function requestedAt(id: string | null) {
  return Number(id?.split(' ')[0]) || 0
}

export function logoutUnfinished() {
  try { return fallback || localStorage.getItem(KEY) !== null } catch { return fallback }
}

export function latestLogout() {
  try {
    const saved = localStorage.getItem(LATEST_KEY)
    return requestedAt(latestFallback) > requestedAt(saved) ? latestFallback : saved
  } catch { return latestFallback }
}

/** Returns false if the browser refused every way to tell other tabs. */
export function setLogoutUnfinished(value: boolean) {
  fallback = false
  let shared = true
  const id = `${Date.now()} ${Math.random()}`
  function save() {
    // Other tabs end their session when they see the marker. The flag must already keep them on their page.
    localStorage.setItem(KEY, '1')
    localStorage.setItem(LATEST_KEY, id)
  }
  try {
    if (!value) localStorage.removeItem(KEY)
    else try { save() } catch {
      // Storage can be full. The saved user is no longer needed, and other tabs wait for the token before they react.
      localStorage.removeItem('user')
      save()
    }
  } catch {
    shared = false
    fallback = value
    if (value) latestFallback = id
  }
  if (value && announce({ logout: id })) shared = true
  listeners.forEach(notify => notify())
  return shared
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
  return withLock('session', { signal }, run)
}
