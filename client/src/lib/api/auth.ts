import { fetchApi } from './core'
import type { User } from '../types'

export function loginApi(email: string, password: string, signal: AbortSignal) {
  return fetchApi<{ user: User; token: string }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  }, signal)
}

export function signupApi(data: { email: string; password: string; name_ar: string; name_en: string; phone?: string; locale?: string }, signal: AbortSignal) {
  return fetchApi<{ user: User; token: string }>('/auth/signup', {
    method: 'POST',
    body: JSON.stringify(data),
  }, signal)
}

/**
 * Ends the login with this token on the server. Without one the server ends no login, because the cookie can hold
 * another tab's. The answer clears the cookie, unless the cookie can belong to someone who logged in since.
 */
export function logoutApi(token: string | null, clearCookie: boolean, signal: AbortSignal) {
  return fetchApi<null>('/auth/logout', {
    method: 'POST', credentials: clearCookie ? 'include' : 'omit', headers: { Authorization: `Bearer ${token ?? 'unknown'}` },
  }, signal)
}

export function changePasswordApi(current_password: string, password: string, signal: AbortSignal) {
  return fetchApi<{ token: string }>('/auth/password', { method: 'PUT', body: JSON.stringify({ current_password, password }) }, signal)
}

export function updateProfile(data: { name_ar?: string; name_en?: string; phone?: string }, headers?: HeadersInit) {
  return fetchApi<Partial<User>>('/auth/me', { method: 'PUT', headers, body: JSON.stringify(data) })
}
