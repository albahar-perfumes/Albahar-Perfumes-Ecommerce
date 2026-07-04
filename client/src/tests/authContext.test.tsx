import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { AuthProvider, useAuth } from '../contexts/AuthContext'
import type { ReactNode } from 'react'

vi.mock('../lib/api', () => ({
  loginApi: vi.fn(),
  signupApi: vi.fn(),
  logoutApi: vi.fn(),
}))

import { loginApi, logoutApi } from '../lib/api'

const mockUser = { id: 1, email: 'test@test.com', name_ar: 'اختبار', name_en: 'Test User', phone: '+96512345678', role: 'customer', locale: 'en', is_wholesale: 0, created_at: '2025-01-01' }

function wrapper({ children }: { children: ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>
}

describe('AuthContext', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('starts with no user and no token', () => {
    const { result } = renderHook(() => useAuth(), { wrapper })
    expect(result.current.user).toBeNull()
    expect(result.current.token).toBeNull()
  })

  it('login sets user and token', async () => {
    vi.mocked(loginApi).mockResolvedValue({ user: mockUser, token: 'jwt-token-123' })
    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await result.current.login('test@test.com', 'password123')
    })

    await waitFor(() => {
      expect(result.current.user).toEqual(mockUser)
      expect(result.current.token).toBe('jwt-token-123')
    })
  })

  it('logout clears user and token', async () => {
    vi.mocked(logoutApi).mockResolvedValue(null)
    localStorage.setItem('user', JSON.stringify(mockUser))
    localStorage.setItem('token', JSON.stringify('existing-token'))

    const { result } = renderHook(() => useAuth(), { wrapper })

    await act(async () => {
      await result.current.logout()
    })

    await waitFor(() => {
      expect(result.current.user).toBeNull()
      expect(result.current.token).toBeNull()
    })
  })

  it('throws when useAuth used outside provider', () => {
    expect(() => {
      renderHook(() => useAuth())
    }).toThrow('useAuth must be used within AuthProvider')
  })
})
