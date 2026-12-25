import { createContext, useContext, useCallback, useEffect, useState, type ReactNode } from 'react'
import { i18n } from '@lingui/core'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { loginApi, signupApi, logoutApi } from '../lib/api'
import { getTokenFromStorage } from '../lib/api/core'
import { changeSession, latestLogout, logoutUnfinished, setLogoutUnfinished, useLogoutUnfinished } from '../lib/logoutState'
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
  login: (email: string, password: string, previewLogin?: boolean) => Promise<void>
  signup: (data: { email: string; password: string; name_ar: string; name_en: string; phone?: string; locale?: string }) => Promise<void>
  logout: () => Promise<void>
  updateUser: (u: User) => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

const LOGOUT_TIMEOUT = 8000

function forgetSession() {
  try {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
  } catch { /* Storage is optional. */ }
}

async function sendLogout(signal: AbortSignal) {
  if (!logoutUnfinished()) return
  await logoutApi(signal)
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

/** Signs in only after the server has ended the previous session on this device. */
function startSession(signIn: () => Promise<{ user: SessionUser; token: string }>) {
  // Another tab can log out while this login waits for its turn or for the server. That logout ends this login too.
  const requestedAfter = latestLogout()
  const current = () => !logoutUnfinished() && latestLogout() === requestedAfter
  return changeSession(async () => {
    if (latestLogout() === requestedAfter) await sendLogout(AbortSignal.timeout(LOGOUT_TIMEOUT)).catch(() => { /* Checked below. */ })
    const session = current() ? await signIn() : null
    if (!session || !current()) {
      throw new Error(i18n.t('Login failed. The previous logout on this device must finish first. Check the connection and try logging in again.'))
    }
    try {
      localStorage.setItem('user', JSON.stringify(session.user))
      localStorage.setItem('token', JSON.stringify(session.token))
    } catch { /* Storage is optional. */ }
    return session
  })
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useLocalStorage<SessionUser | null>('user', null, true)
  const [token, setToken] = useLocalStorage<string | null>('token', null)
  const [requestedLogout, setRequestedLogout] = useState(false)
  const unfinished = useLogoutUnfinished()
  // Wait for a failed attempt before showing the logout warning.
  const [logoutFailed, setLogoutFailed] = useState(logoutUnfinished)
  if (!unfinished && logoutFailed) setLogoutFailed(false)

  const login = useCallback(async (email: string, password: string, previewLogin = false) => {
    const { user: u, token: t } = await startSession(async () => {
      const session = await loginApi(email, password)
      return previewLogin ? { ...session, user: { ...session.user, previewLogin: true } } : session
    })
    setRequestedLogout(false)
    setUser(u)
    setToken(t)
  }, [setUser, setToken])

  const signup = useCallback(async (data: { email: string; password: string; name_ar: string; name_en: string; phone?: string; locale?: string }) => {
    const { user: u, token: t } = await startSession(() => signupApi(data))
    setRequestedLogout(false)
    setUser(u)
    setToken(t)
  }, [setUser, setToken])

  const logout = useCallback(async () => {
    setRequestedLogout(true)
    setLogoutFailed(false)
    setLogoutUnfinished(true)
    // Clear storage now. The page can close or reload before the server responds or useLocalStorage runs its effects.
    forgetSession()
    await finishLogout().catch(() => {
      console.warn('logout: server unreachable, session cleared locally')
      setLogoutFailed(true)
    })
    setUser(null)
    setToken(null)
  }, [setUser, setToken])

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
    setUser(previous => previous?.id !== u.id ? previous : previous.previewLogin ? { ...u, previewLogin: true } : u)
  }, [setUser])

  useEffect(() => {
    function clearSession() {
      setUser(null)
      setToken(null)
    }
    function handleStorage(e: StorageEvent) {
      if (e.key === 'token') {
        const raw = e.newValue
        if (!raw || raw === 'null') {
          clearSession()
        } else {
          // Someone logged in from another tab after this one logged out.
          setRequestedLogout(false)
          setToken(getTokenFromStorage())
        }
      }
    }
    window.addEventListener('storage', handleStorage)
    window.addEventListener('session-expired', clearSession)
    return () => {
      window.removeEventListener('storage', handleStorage)
      window.removeEventListener('session-expired', clearSession)
    }
  }, [setUser, setToken])

  return (
    <AuthContext.Provider value={{ user, token, requestedLogout, logoutPending: unfinished, logoutFailed, login, signup, logout, updateUser }}>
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
