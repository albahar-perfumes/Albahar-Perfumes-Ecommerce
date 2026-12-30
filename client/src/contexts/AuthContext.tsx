import { createContext, useContext, useCallback, useEffect, useState, type ReactNode } from 'react'
import { i18n } from '@lingui/core'
import { changePasswordApi, loginApi, signupApi, logoutApi } from '../lib/api'
import { activeToken, getTokenFromStorage, keepUnsavedLogin, loginCurrent, tokenMatches } from '../lib/api/core'
import { announceLogin, changeSession, hearSessions, LATEST_KEY, latestLogout, logoutUnfinished, setLogoutUnfinished, subscribeLogout, unfinishedLogout, useLogoutUnfinished } from '../lib/logoutState'
import type { User } from '../lib/types'

// A preview sign-in is shared with other tabs, but it does not claim guest favourites.
type SessionUser = User & { previewLogin?: true }

interface AuthContextValue {
  user: SessionUser | null
  token: string | null
  requestedLogout: boolean
  /** The server has not confirmed logout, so the login cookie may still work. */
  logoutPending: boolean
  /** The latest attempt to finish a pending logout failed. */
  logoutFailed: boolean
  /** The browser refused every way to tell other tabs about the last logout here, so they can still be logged in. */
  otherTabsOpen: boolean
  login: (email: string, password: string, previewLogin?: boolean) => Promise<void>
  signup: (data: { email: string; password: string; name_ar: string; name_en: string; phone?: string; locale?: string }) => Promise<void>
  logout: () => Promise<void>
  /** Ends the owner's sessions on other devices. This device keeps a new token. */
  changePassword: (current: string, password: string) => Promise<void>
  updateUser: (u: User) => void
  /** Reads the saved login again after finding one shopper's details beside another shopper's token. */
  reloadSession: () => void
  /**
   * Whether this page's login, or the absence of one, is still current. Another tab can log in or out before this page
   * hears about it. If so, this reads the saved login again and the page changes to it.
   */
  checkSession: () => boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

const LOGOUT_TIMEOUT = 8000

// The token this tab last read or saved, and the latest logout when it did.
let knownToken = getTokenFromStorage()
let knownAfter = latestLogout()
function know(token: string | null) {
  knownToken = token
  knownAfter = latestLogout()
}
// The user of a login that storage could not keep. core.ts keeps its token.
let unsavedUser: SessionUser | null = null

function savedUser() {
  try { return JSON.parse(localStorage.getItem('user') ?? 'null') as SessionUser | null } catch { return null }
}

/** The login this tab should use now, whatever it has heard so far. */
function currentSession() {
  if (logoutUnfinished()) return null
  const saved = savedUser()
  const savedToken = getTokenFromStorage()
  if (savedToken) {
    // This login replaces one that this tab could not store. That one does not return when this one ends.
    unsavedUser = null
    keepUnsavedLogin(null)
    return saved && tokenMatches(savedToken, saved.id) ? { user: saved, token: savedToken } : null
  }
  const kept = unsavedUser && activeToken()
  return kept ? { user: unsavedUser!, token: kept } : null
}

// Only a login, a logout or a profile change saves the session. A tab that saved what it heard from another tab could
// bring back a login that has just ended.
function saveSession({ user, token }: { user: SessionUser; token: string }) {
  know(token)
  try {
    localStorage.setItem('user', JSON.stringify(user))
    localStorage.setItem('token', JSON.stringify(token))
  } catch {
    // Storage can be full or blocked. This user must not stay saved next to the previous user's token.
    forgetSession()
    unsavedUser = user
    keepUnsavedLogin({ token, userId: user.id })
  }
}

function forgetSession() {
  know(null)
  unsavedUser = null
  keepUnsavedLogin(null)
  try {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
  } catch { /* Storage is optional. */ }
}

async function sendLogout(signal: AbortSignal): Promise<void> {
  const logout = unfinishedLogout()
  if (!logout) return
  await logoutApi(logout.token, logout.current(), signal)
  // Another tab can finish this logout first and log in again before this answer arrives.
  if (!logout.current()) return logout.forget() ? sendLogout(signal) : undefined
  // A login that was already on its way may have saved a session since the logout was requested.
  forgetSession()
  window.dispatchEvent(new Event('session-expired'))
  setLogoutUnfinished(false)
}

let finishing: Promise<void> | null = null

function finishLogout() {
  if (finishing) return finishing
  // A lost connection can leave the logout request waiting indefinitely.
  const signal = AbortSignal.timeout(LOGOUT_TIMEOUT)
  finishing = changeSession(() => sendLogout(signal), signal).finally(() => { finishing = null })
  return finishing
}

let signingIn: AbortController | null = null

/** Signs in only after the server has ended the previous session on this device. */
function startSession(signIn: (signal: AbortSignal) => Promise<{ user: SessionUser; token: string }>, passwordChange = false) {
  // Another tab can log out while this login waits for its turn or for the server. That logout ends this login too.
  const requestedAfter = latestLogout()
  const current = () => !logoutUnfinished() && latestLogout() === requestedAfter
  // Logout waits for this login to end, so stop a login that may never be answered. The logout request then also
  // removes the cookie if the server had already answered.
  const stopped = new AbortController()
  if (!passwordChange) {
    // The shopper can leave a login that is never answered and submit another. Only the last one counts.
    signingIn?.abort()
    signingIn = stopped
  }
  hearSessions(stopped, true)
  const unsubscribe = subscribeLogout(() => { if (latestLogout() !== requestedAfter) stopped.abort() })
  const ended = () => new Error(i18n.t('Login failed. The previous logout on this device must finish first. Check the connection and try logging in again.'))
  return changeSession(async () => {
    if (latestLogout() === requestedAfter) await sendLogout(AbortSignal.timeout(LOGOUT_TIMEOUT)).catch(() => { /* Checked below. */ })
    const session = current() ? await signIn(stopped.signal).catch((error: unknown) => {
      if (stopped.signal.aborted) return null
      throw error
    }) : null
    if (!session || !current()) throw ended()
    saveSession(session)
    announceLogin(session.user.id)
    return session
  }).then(session => {
    // A logout in another tab can become visible here while the lock is released.
    if (current()) return session
    forgetSession()
    throw ended()
  }).finally(() => {
    unsubscribe()
    hearSessions(stopped, false)
  })
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState(savedUser)
  const [token, setToken] = useState(getTokenFromStorage)
  const [requestedLogout, setRequestedLogout] = useState(false)
  const unfinished = useLogoutUnfinished()
  // Wait for a failed attempt before showing the logout warning.
  const [logoutFailed, setLogoutFailed] = useState(logoutUnfinished)
  if (!unfinished && logoutFailed) setLogoutFailed(false)
  // An admin logout reloads the page and leaves this in its history entry.
  const [otherTabsOpen, setOtherTabsOpen] = useState(() => !!history.state?.usr?.otherTabsOpen)
  // A screen reader announces only a change, so the message has to come after the page.
  const [messageWaits, setMessageWaits] = useState(otherTabsOpen)

  useEffect(() => {
    if (!messageWaits) return
    // Do not repeat the message when the shopper reloads or returns to this entry later.
    history.replaceState({ ...history.state, usr: { ...history.state?.usr, otherTabsOpen: undefined } }, '')
    const timer = setTimeout(() => setMessageWaits(false), 500)
    return () => clearTimeout(timer)
  }, [messageWaits])

  const login = useCallback(async (email: string, password: string, previewLogin = false) => {
    const { user: u, token: t } = await startSession(async signal => {
      const session = await loginApi(email, password, signal)
      return previewLogin ? { ...session, user: { ...session.user, previewLogin: true } } : session
    })
    setRequestedLogout(false)
    setOtherTabsOpen(false)
    setUser(u)
    setToken(t)
  }, [setUser, setToken])

  const signup = useCallback(async (data: { email: string; password: string; name_ar: string; name_en: string; phone?: string; locale?: string }) => {
    const { user: u, token: t } = await startSession(signal => signupApi(data, signal))
    setRequestedLogout(false)
    setOtherTabsOpen(false)
    setUser(u)
    setToken(t)
  }, [setUser, setToken])

  const changePassword = useCallback(async (current: string, password: string) => {
    if (!user) return
    const session = await startSession(async signal => ({ user, ...await changePasswordApi(current, password, signal) }), true)
    // A slow answer can arrive after the old session expired here and the login form replaced the page.
    setUser(session.user)
    setToken(session.token)
  }, [user])

  const logout = useCallback(async () => {
    setRequestedLogout(true)
    setLogoutFailed(false)
    // Another tab can have replaced this page's login. This logout ends the one in use now.
    const ending = activeToken() ?? token
    // A confirmation can stay open while the login it was for is logged out. That logout still knows which login to end.
    if (ending || !logoutUnfinished()) setOtherTabsOpen(!setLogoutUnfinished(true, ending))
    // Clear storage now. The page can close or reload before the server responds.
    forgetSession()
    await finishLogout().catch(() => {
      console.warn('logout: server unreachable, session cleared locally')
      setLogoutFailed(true)
    })
    setUser(null)
    setToken(null)
  }, [token, setUser, setToken])

  useEffect(() => {
    if (!unfinished) return
    const retry = () => { finishLogout().catch(() => { setLogoutFailed(true) }) }
    retry()
    const timer = setInterval(retry, 10_000)
    window.addEventListener('online', retry)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', retry)
    }
  }, [unfinished])

  const updateUser = useCallback((u: User) => {
    // A profile request can finish after its user logged out.
    const update = (previous: SessionUser | null) => previous?.id !== u.id ? previous : previous.previewLogin ? { ...u, previewLogin: true as const } : u
    setUser(update)
    unsavedUser = update(unsavedUser)
    try { if (savedUser()?.id === u.id) localStorage.setItem('user', JSON.stringify(update(savedUser()))) } catch { /* Storage is optional. */ }
  }, [setUser])

  const reloadSession = useCallback(() => {
    const session = currentSession()
    know(session && getTokenFromStorage())
    if (session) setOtherTabsOpen(false)
    setUser(session?.user ?? null)
    setToken(session?.token ?? null)
  }, [setUser, setToken])

  // A profile change keeps the same login, so pages that depend on this check do not start again.
  const userId = user?.id
  const checkSession = useCallback(() => {
    // A login saves its user before its token, so the token alone tells whether this login is still current.
    // A guest page stays a guest while the saved user and token belong to different shoppers.
    if (userId ? !!token && tokenMatches(token, userId) && loginCurrent(token) : !currentSession()) return true
    reloadSession()
    return false
  }, [userId, token, reloadSession])

  useEffect(() => {
    function clearSession() {
      forgetSession()
      setUser(null)
      setToken(null)
    }
    function handleStorage(e: StorageEvent) {
      if (e.key !== null && !['user', 'token', LATEST_KEY].includes(e.key)) return
      // A logout can remove the user early to make room for its markers. Those or the token end the session here.
      if (e.key === 'user' && e.newValue === null) return
      // Another tab's logout can become visible here just after this tab saved a login that it should have ended.
      // A different token belongs to someone who logged in after that logout. So does a token that this tab read when it
      // could already see the latest logout, even if the event for that logout arrives late.
      if (e.key === LATEST_KEY && getTokenFromStorage() === knownToken && latestLogout() !== knownAfter) return clearSession()
      readSession()
      // A late event for a token that ended earlier must not end a login this tab could not store.
      if (e.key === 'token' && !knownToken && !activeToken()) {
        setUser(null)
        setToken(null)
      }
    }
    function readSession() {
      const saved = savedUser()
      const savedToken = getTokenFromStorage()
      if (savedToken === knownToken) {
        // A login saves its user before its token. Until the token arrives, only accept changes to the same user.
        setUser(previous => saved && saved.id === previous?.id ? saved : previous)
        return
      }
      know(savedToken)
      if (savedToken) {
        unsavedUser = null
        keepUnsavedLogin(null)
      }
      // Someone logged in from another tab after this one logged out.
      if (knownToken) {
        setRequestedLogout(false)
        setOtherTabsOpen(false)
      }
      setToken(knownToken)
      setUser(knownToken ? saved : null)
    }
    // Another tab's login or logout can end a login this tab could not store. Close its pages at once.
    function handleAnnounced() {
      if (!unsavedUser || activeToken()) return
      unsavedUser = null
      keepUnsavedLogin(null)
      reloadSession()
    }
    // The Back button can restore a page that missed a login or logout in another tab.
    function handlePageShow(e: PageTransitionEvent) {
      if (e.persisted && getTokenFromStorage() !== knownToken) readSession()
    }
    window.addEventListener('pageshow', handlePageShow)
    window.addEventListener('storage', handleStorage)
    window.addEventListener('session-expired', clearSession)
    window.addEventListener('session-announced', handleAnnounced)
    return () => {
      window.removeEventListener('pageshow', handlePageShow)
      window.removeEventListener('storage', handleStorage)
      window.removeEventListener('session-expired', clearSession)
      window.removeEventListener('session-announced', handleAnnounced)
    }
  }, [setUser, setToken, reloadSession])

  return (
    <AuthContext.Provider value={{ user, token, requestedLogout, logoutPending: unfinished, logoutFailed, otherTabsOpen: otherTabsOpen && !messageWaits, login, signup, logout, changePassword, updateUser, reloadSession, checkSession }}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
