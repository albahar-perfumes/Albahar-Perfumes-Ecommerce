import { useSyncExternalStore } from 'react'
import { withLock } from './locks'

// Only the server can end a login and clear its HttpOnly cookie. Until it confirms the logout, this keeps the token of
// the login to end, so a late retry never ends a newer one.
const KEY = 'logout-unfinished'
// Saved instead when full storage has no room for the token. Only the tab that logged out then knows which login to end.
const NO_TOKEN = '1'
// Use memory only when storage is blocked or has no room for the token. Another tab may have finished logging out and
// signed someone else in. `marked` tells whether storage kept NO_TOKEN.
let fallback: { login: string; marked: boolean } | null = null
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

function unfinished() {
  if (fallback) return fallback.login
  try { return localStorage.getItem(KEY) } catch { return null }
}

export function logoutUnfinished() {
  return unfinished() !== null
}

/**
 * The token of the login to end, if this tab knows it, and whether that logout is still the unfinished one. It is not
 * once another tab has finished it, and then the cookie and the saved login can belong to someone else.
 */
export function unfinishedLogout() {
  const login = unfinished()
  if (login === null) return null
  const current = () => {
    if (unfinished() !== login) return false
    if (!fallback) return true
    // The logout removed the saved token, so a saved one belongs to a newer login. Any marker other than the one this tab
    // saved, if it could, belongs to a newer logout.
    try { return !localStorage.getItem('token') && localStorage.getItem(KEY) === (fallback.marked ? NO_TOKEN : null) } catch { return true }
  }
  return { token: login === NO_TOKEN ? null : login, current }
}

/** Forgets a login that this tab alone had to end. */
export function forgetUnsavedLogout() {
  if (!fallback) return
  fallback = null
  listeners.forEach(notify => notify())
}

export function latestLogout() {
  try {
    const saved = localStorage.getItem(LATEST_KEY)
    return requestedAt(latestFallback) > requestedAt(saved) ? latestFallback : saved
  } catch { return latestFallback }
}

/** Takes the token of the login to end. Returns false if the browser refused every way to tell other tabs. */
export function setLogoutUnfinished(value: boolean, token: string | null = null) {
  fallback = null
  const login = token ?? NO_TOKEN
  let shared = true
  const id = `${Date.now()} ${Math.random()}`
  function save(login: string) {
    // Other tabs end their session when they see the marker. The flag must already keep them on their page.
    localStorage.setItem(KEY, login)
    localStorage.setItem(LATEST_KEY, id)
  }
  try {
    if (!value) localStorage.removeItem(KEY)
    else try { save(login) } catch {
      // Storage can be full. The saved user is no longer needed, and other tabs wait for the token before they react.
      localStorage.removeItem('user')
      try { save(login) } catch {
        // The saved token takes the room that this one needs. The marker has to be there before it goes.
        localStorage.setItem(KEY, NO_TOKEN)
        localStorage.removeItem('token')
        try { save(login) } catch {
          fallback = { login, marked: true }
          save(NO_TOKEN)
        }
      }
    }
  } catch {
    shared = false
    if (value) {
      fallback ??= { login, marked: false }
      latestFallback = id
    }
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
