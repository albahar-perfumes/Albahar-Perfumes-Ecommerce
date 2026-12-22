import { createContext, useContext, useCallback, useEffect, useState, type ReactNode } from 'react'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { loginApi, signupApi, logoutApi } from '../lib/api'
import { getTokenFromStorage } from '../lib/api/core'
import type { User } from '../lib/types'

// A preview sign-in is shared with other tabs, but it does not claim guest favourites.
type SessionUser = User & { previewLogin?: true }

interface AuthContextValue {
  user: SessionUser | null
  token: string | null
  requestedLogout: boolean
  login: (email: string, password: string, previewLogin?: boolean) => Promise<void>
  signup: (data: { email: string; password: string; name_ar: string; name_en: string; phone?: string; locale?: string }) => Promise<void>
  logout: () => Promise<void>
  updateUser: (u: User) => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useLocalStorage<SessionUser | null>('user', null, true)
  const [token, setToken] = useLocalStorage<string | null>('token', null)
  const [requestedLogout, setRequestedLogout] = useState(false)

  const login = useCallback(async (email: string, password: string, previewLogin = false) => {
    const { user: u, token: t } = await loginApi(email, password)
    setRequestedLogout(false)
    setUser(previewLogin ? { ...u, previewLogin: true } : u)
    setToken(t)
  }, [setUser, setToken])

  const signup = useCallback(async (data: { email: string; password: string; name_ar: string; name_en: string; phone?: string; locale?: string }) => {
    const { user: u, token: t } = await signupApi(data)
    setRequestedLogout(false)
    setUser(u)
    setToken(t)
  }, [setUser, setToken])

  const logout = useCallback(async () => {
    setRequestedLogout(true)
    await logoutApi().catch(() => { console.warn('logout: server unreachable, session cleared locally') })
    // A caller can load a new document before useLocalStorage's effects run.
    try {
      localStorage.removeItem('token')
      localStorage.removeItem('user')
    } catch { /* Storage is optional. Still clear the session in memory. */ }
    setUser(null)
    setToken(null)
  }, [setUser, setToken])

  const updateUser = useCallback((u: User) => {
    setUser(previous => previous?.previewLogin && previous.id === u.id ? { ...u, previewLogin: true } : u)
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
    <AuthContext.Provider value={{ user, token, requestedLogout, login, signup, logout, updateUser }}>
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
