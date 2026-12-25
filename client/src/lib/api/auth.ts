import { fetchApi } from './core'
import type { User } from '../types'

export function loginApi(email: string, password: string) {
  return fetchApi<{ user: User; token: string }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
}

export function signupApi(data: { email: string; password: string; name_ar: string; name_en: string; phone?: string; locale?: string }) {
  return fetchApi<{ user: User; token: string }>('/auth/signup', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export function logoutApi(signal: AbortSignal) {
  return fetchApi<null>('/auth/logout', { method: 'POST', credentials: 'include' }, signal)
}

export function updateProfile(data: { name_ar?: string; name_en?: string; phone?: string }) {
  return fetchApi<User>('/auth/me', { method: 'PUT', body: JSON.stringify(data) })
}
