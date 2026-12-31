import type { ApiResponse } from '../types'
import { changeSession, hearSessions, latestLogout, logoutUnfinished, replacedSince } from '../logoutState'

export class HttpError extends Error {
  status: number
  data: unknown
  constructor(status: number, message: string, data?: unknown) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.data = data
  }
}

const MAX_TOKEN_BYTES = 2048

export function getTokenFromStorage(): string | null {
  try {
    const raw = localStorage.getItem('token')
    if (!raw || raw === 'null' || raw === '""') return null
    const parsed = (() => {
      try { return JSON.parse(raw) } catch { return raw }
    })()
    if (typeof parsed !== 'string' || parsed.length > MAX_TOKEN_BYTES) {
      localStorage.removeItem('token')
      console.warn('getTokenFromStorage: corrupted token cleared from localStorage')
      return null
    }
    return parsed
  } catch {
    return null
  }
}

/**
 * Whether a login token names this user. The server rejects a token that cannot be read, so it counts as a match.
 * Without a token the request uses the login cookie, which can belong to someone else.
 */
export function tokenMatches(token: string | null, userId: number) {
  if (!token) return false
  try {
    const { id } = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')))
    return id === undefined || id === userId
  } catch { return true }
}

// A login this tab could not store because storage is full or blocked, and the latest logout before it. Other tabs
// cannot see it, so it ends with any logout or when another shopper logs in.
let unsaved: { token: string; userId: number; after: string | null; at: number } | null = null

export function keepUnsavedLogin(login: { token: string; userId: number } | null) {
  unsaved = login && { ...login, after: latestLogout(), at: Date.now() }
  hearSessions('unsaved', !!login)
}

// Another tab's saved login replaces a login this tab could not store, and that login does not return when it ends.
function storedToken() {
  const saved = getTokenFromStorage()
  if (saved && unsaved) keepUnsavedLogin(null)
  return saved
}

/**
 * Whether this login is still the one in use. Another tab's login replaces the stored token, and a logout removes it.
 * A login this tab could not store lasts until a logout or another shopper's login.
 */
export function loginCurrent(token: string | null) {
  if (!token || logoutUnfinished()) return false
  const saved = storedToken()
  return saved === token || (!saved && unsaved?.token === token && unsaved.after === latestLogout()
    && !replacedSince(unsaved.userId, unsaved.at))
}

/** Sends a request with this login, or as a guest without one, whatever another tab has saved since. */
export function asLogin(token: string | null): RequestInit {
  return token ? { headers: { Authorization: `Bearer ${token}` } } : { credentials: 'omit' }
}

/** The token this tab's requests use. */
export function activeToken() {
  return storedToken() ?? (unsaved && loginCurrent(unsaved.token) ? unsaved.token : null)
}

const BASE = import.meta.env.VITE_API_BASE || '/api'

function authHeaders(): Record<string, string> {
  const token = logoutUnfinished() ? null : activeToken()
  if (token) return { Authorization: `Bearer ${token}` }
  return {}
}

// Omit the previous user's cookie until the server confirms logout. authHeaders omits the token too.
function credentials() {
  return logoutUnfinished() ? 'omit' : 'include'
}

function expireSession(status: number, authorization?: string) {
  if (status !== 401 || !authorization) return
  const current = () => authorization === `Bearer ${activeToken()}`
  const expire = () => {
    if (!current()) return
    keepUnsavedLogin(null)
    try {
      localStorage.removeItem('token')
      localStorage.removeItem('user')
    } catch { /* Storage can be blocked. */ }
    window.dispatchEvent(new Event('session-expired'))
  }
  // A password change in any tab ends the old token before the new one is saved. Wait for it, then check again.
  // A login or password request that is never answered must not keep an ended session open.
  void changeSession(async () => {
    if (!current()) return
    // In Firefox, another tab's new token can become visible here only after that tab releases the lock.
    // This wait makes removing the new token unlikely, not impossible.
    await new Promise(resolve => setTimeout(resolve, 250))
    expire()
  }, AbortSignal.timeout(10_000)).catch(expire)
}

const unanswered = () => window.dispatchEvent(new Event('request-unanswered'))

// A shop read can come from the browser's cache. Other responses confirm the server is reachable.
function answered(path: string, method = 'GET') {
  if (method.toUpperCase() !== 'GET' || /^\/(admin|auth)\//.test(path)) window.dispatchEvent(new Event('request-answered'))
}

/**
 * Ask the admin to check the connection if a network request fails or takes more than two seconds.
 * Check separately so we never cancel or repeat a request that may be saving changes.
 */
async function send<T>(path: string, init: RequestInit, read: (response: Response) => Promise<T>) {
  const slow = setTimeout(unanswered, 2000)
  try {
    const response = await fetch(`${BASE}${path}`, { credentials: credentials(), ...init })
    const body = await read(response)
    answered(path, init.method)
    return { response, body }
  } catch (error) {
    if (error instanceof HttpError) answered(path, init.method)
    else if (!init.signal?.aborted) unanswered()
    throw error
  } finally { clearTimeout(slow) }
}

export async function fetchPdf(path: string) {
  const headers = authHeaders()
  const { body } = await send(path, { headers }, response => {
    if (!response.ok || !response.headers.get('content-type')?.startsWith('application/pdf')) {
      expireSession(response.status, headers.Authorization)
      throw new HttpError(response.status, 'Invoice unavailable')
    }
    return response.blob()
  })
  return body
}

export function saveFile(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(blob)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}

/** Sends a form and reports upload progress, which fetch cannot do. */
export function uploadForm<T>(path: string, method: 'POST' | 'PUT', form: FormData, onProgress: (percent: number) => void, signal: AbortSignal) {
  const headers = authHeaders()
  return new Promise<T>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open(method, `${BASE}${path}`)
    request.withCredentials = true
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value)
    request.upload.onprogress = e => { if (e.lengthComputable) onProgress(Math.floor(e.loaded / e.total * 100)) }
    request.onload = () => {
      answered(path, method)
      expireSession(request.status, headers.Authorization)
      let body: ApiResponse<T> | undefined
      try { body = JSON.parse(request.responseText) as ApiResponse<T> } catch { /* A proxy can answer with HTML. */ }
      if (request.status === 200 && body?.ok) resolve(body.data as T)
      else reject(new HttpError(request.status, body?.error || 'Upload failed'))
    }
    request.onerror = () => {
      unanswered()
      reject(new Error('Upload failed'))
    }
    const slow = setTimeout(unanswered, 2000)
    request.onloadend = () => clearTimeout(slow)
    request.onabort = () => reject(new DOMException('Request was cancelled', 'AbortError'))
    signal.addEventListener('abort', () => request.abort())
    request.send(form)
  })
}

export async function fetchApi<T>(path: string, init?: RequestInit, signal?: AbortSignal): Promise<T> {
  const body = await request<T>(path, init, signal)
  return body.data as T
}

export async function fetchPage<T>(path: string, signal?: AbortSignal, headers?: HeadersInit) {
  const body = await request<T[]>(path, { headers }, signal)
  if (!Array.isArray(body.data) || typeof body.total !== 'number') throw new Error('Invalid page response')
  return { data: body.data, total: body.total, page: body.page, limit: body.limit }
}

/** The whole response, for the few that carry more than data. */
export async function request<T>(path: string, init?: RequestInit, signal = init?.signal ?? undefined) {
  // A lost response does not mean the server failed to commit the write.
  const delays = (init?.method ?? 'GET').toUpperCase() === 'GET' ? [500, 1000] : []
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const mergedInit = { ...init, signal }
      // A guest's request leaves out the login cookie, so it must leave out a login saved by another tab too.
      const mergedHeaders: Record<string, string> = init?.credentials === 'omit' ? {} : { ...authHeaders() }
      if (!(init?.body instanceof FormData)) {
        mergedHeaders['Content-Type'] = 'application/json'
      }
      if (init?.headers) {
        if (init.headers instanceof Headers) {
          init.headers.forEach((v, k) => { mergedHeaders[k] = v })
        } else if (Array.isArray(init.headers)) {
          for (const [k, v] of init.headers) { mergedHeaders[k] = v }
        } else {
          Object.assign(mergedHeaders, init.headers)
        }
      }
      const { response: res, body: text } = await send(path, { ...mergedInit, headers: mergedHeaders },
        response => response.text().catch(() => { throw new Error('Failed to read server response') }))
      if (!res.ok) {
        expireSession(res.status, mergedHeaders.Authorization)
        try {
          const eb = JSON.parse(text) as ApiResponse<T>
          throw new HttpError(res.status, eb.error || `Server returned ${res.status}: ${res.statusText}`, eb.data)
        } catch (e) {
          if (e instanceof SyntaxError) throw new HttpError(res.status, `Server returned ${res.status}: ${res.statusText}`)
          throw e
        }
      }
      let body: ApiResponse<T>
      try {
        body = JSON.parse(text) as ApiResponse<T>
      } catch {
        throw new Error('Invalid server response format')
      }
      if (!body.ok) throw new Error(body.error || 'Request failed')
      return body
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err
      if (signal?.aborted) throw new DOMException('Request was cancelled', 'AbortError')
      if (err instanceof HttpError && err.status >= 400 && err.status < 500) throw err
      if (attempt < delays.length) {
        console.warn(`fetchApi: ${path.split('?')[0]} failed (attempt ${attempt + 1}/${delays.length + 1}), retrying in ${delays[attempt]}ms...`)
        await new Promise(r => setTimeout(r, delays[attempt]))
      } else {
        throw err
      }
    }
  }
  throw new Error('Unexpected: loop exhausted without returning or throwing')
}
