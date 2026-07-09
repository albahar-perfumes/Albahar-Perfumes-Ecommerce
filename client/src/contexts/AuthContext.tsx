import { createContext, useContext, useCallback, useEffect, type ReactNode } from 'react'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { loginApi, signupApi, logoutApi } from '../lib/api'
import type { User } from '../lib/types'

interface AuthContextValue {
  user: User | null
  token: string | null
  login: (email: string, password: string) => Promise<void>
  signup: (data: { email: string; password: string; name_ar: string; name_en: string; phone?: string; locale?: string }) => Promise<void>
  logout: () => Promise<void>
  updateUser: (u: User) => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useLocalStorage<User | null>('user', null)
  const [token, setToken] = useLocalStorage<string | null>('token', null)

  const login = useCallback(async (email: string, password: string) => {
    const { user: u, token: t } = await loginApi(email, password)
    setUser(u)
    setToken(t)
  }, [setUser, setToken])

  const signup = useCallback(async (data: { email: string; password: string; name_ar: string; name_en: string; phone?: string; locale?: string }) => {
    const { user: u, token: t } = await signupApi(data)
    setUser(u)
    setToken(t)
  }, [setUser, setToken])

  const logout = useCallback(async () => {
    await logoutApi().catch(() => { console.warn('logout: server unreachable, session cleared locally') })
    setUser(null)
    setToken(null)
  }, [setUser, setToken])

  const updateUser = useCallback((u: User) => {
    setUser(u)
  }, [setUser])

  useEffect(() => {
    function handleStorage(e: StorageEvent) {
      if (e.key === 'token') {
        const raw = e.newValue
        if (!raw || raw === 'null') {
          setUser(null)
          setToken(null)
        } else {
          setToken(raw)
        }
      }
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [setUser, setToken])

  return (
    <AuthContext.Provider value={{ user, token, login, signup, logout, updateUser }}>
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
