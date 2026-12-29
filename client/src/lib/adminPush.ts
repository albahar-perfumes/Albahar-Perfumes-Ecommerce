import { createContext } from 'react'
import { activeToken, fetchApi } from './api/core'
import { isInstalledApp } from './adminApp'

export type PushState = 'on' | 'off' | 'blocked' | 'unsupported' | 'iphone'
export type PushDevice = { state: PushState; key: string }
type Locale = 'ar' | 'en'

const { userAgent, platform, maxTouchPoints } = navigator
// iPadOS identifies itself as a Mac. Safari offers notifications there only in an app added to the Home Screen.
const apple = /iPhone|iPad|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function subscription() {
  const registration = await navigator.serviceWorker.getRegistration('/admin')
  return await registration?.pushManager.getSubscription() ?? null
}

// Staff can leave Today and return while a change is still being saved. Reading waits for it, so the answer is never older.
let pending: Promise<unknown> | undefined

async function save<T>(change: (checkSession: () => void) => Promise<T>) {
  // Someone else can sign in while the browser asks for permission. The change must not reach their account.
  const token = activeToken()
  const saving = change(() => { if (activeToken() !== token) throw new Error('Session changed') })
  pending = saving
  try { return await saving } finally { if (pending === saving) pending = undefined }
}

const settled = () => pending?.catch(() => { /* The switch that started the change shows the failure. */ })

const bytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

const readStatus = (endpoint: string | undefined, locale: Locale, signal: AbortSignal) =>
  fetchApi<{ key: string | null; on: boolean }>('/admin/push/status', { method: 'POST', body: JSON.stringify({ endpoint, locale }) }, signal)

/** Whether this device gets store notifications for the signed-in account. Null when the server cannot send them. */
export async function readPush(locale: Locale, signal: AbortSignal): Promise<PushDevice | null> {
  await settled()
  const outsideApp = apple && !isInstalledApp()
  let available = !outsideApp && supported()
  let endpoint: string | undefined
  if (available) {
    try { endpoint = (await subscription())?.endpoint } catch (error) {
      // Some private windows refuse service workers. After any other failure, the device can still have notifications on.
      if (!(error instanceof DOMException && error.name === 'SecurityError')) throw error
      available = false
    }
  }
  const { key, on } = await readStatus(endpoint, locale, signal)
  if (!key) return null
  if (!available) return { state: outsideApp ? 'iphone' : 'unsupported', key }
  if (Notification.permission === 'denied') return { state: 'blocked', key }
  return { state: on && Notification.permission === 'granted' ? 'on' : 'off', key }
}

/** Keeps the notifications of this device in the language of the admin. */
export async function updatePushLocale(locale: Locale, signal: AbortSignal) {
  await settled()
  const device = supported() && await subscription()
  if (device && !signal.aborted) await readStatus(device.endpoint, locale, signal)
}

/** Call from the click itself: browsers ask for permission only after the person acts. */
export const turnOnPush = (key: string, locale: Locale) => save<PushState>(async checkSession => {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off'
  await navigator.serviceWorker.register('/admin-sw.js', { scope: '/admin' })
  const { pushManager } = await navigator.serviceWorker.ready
  const serverKey = bytes(key)
  let device = await pushManager.getSubscription()
  // The keys can change on the server. The browser then needs a new subscription.
  const used = device?.options.applicationServerKey
  if (device && (!used || serverKey.toString() !== new Uint8Array(used).toString())) {
    await device.unsubscribe()
    device = null
  }
  device ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey })
  const { endpoint, keys } = device.toJSON()
  checkSession()
  await fetchApi<null>('/admin/push', { method: 'PUT', body: JSON.stringify({ endpoint, keys, locale }) })
  return 'on'
})

/** Answers the service worker, which then sends the admin address of the tapped notification to one open admin. */
export function onNotificationOpened(open: (path: string) => void) {
  const listener = ({ data, ports: [port] }: MessageEvent) => {
    if (data?.type !== 'open-notification' || !port) return
    port.onmessage = ({ data: path }: MessageEvent<string>) => open(path)
    port.postMessage('ready')
  }
  navigator.serviceWorker?.addEventListener('message', listener)
  return () => navigator.serviceWorker?.removeEventListener('message', listener)
}

/** Whether a tapped notification waits for staff to open it. */
export const NotificationWaiting = createContext(false)

/** An order number from a notification address, or undefined when the text is not one. */
export function linkedOrder(value: string | null) {
  return value && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : undefined
}

/** The browser keeps its subscription, because someone else can turn notifications on here before this change is answered. */
export const turnOffPush = () => save(async checkSession => {
  const device = await subscription()
  if (!device) return
  checkSession()
  await fetchApi<null>('/admin/push', { method: 'DELETE', body: JSON.stringify({ endpoint: device.endpoint }) })
})
