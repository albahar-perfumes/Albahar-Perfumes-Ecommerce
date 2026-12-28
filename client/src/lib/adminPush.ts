import { fetchApi } from './api/core'
import { isInstalledApp } from './adminApp'

export type PushState = 'on' | 'off' | 'blocked' | 'unsupported' | 'iphone'
export type PushDevice = { state: PushState; key: string }
type Locale = 'ar' | 'en'

const { userAgent, platform, maxTouchPoints } = navigator
// iPadOS identifies itself as a Mac. Safari offers notifications there only in an app added to the Home Screen.
const apple = /iPhone|iPad|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function subscription() {
  try {
    const registration = await navigator.serviceWorker.getRegistration('/admin')
    return await registration?.pushManager.getSubscription() ?? null
  } catch { return null } // Some private windows refuse service workers.
}

const bytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

/** Whether this device gets store notifications for the signed-in account. Null when the server cannot send them. */
export async function readPush(locale: Locale, signal: AbortSignal): Promise<PushDevice | null> {
  const endpoint = supported() ? (await subscription())?.endpoint : undefined
  const { key, on } = await fetchApi<{ key: string | null; on: boolean }>('/admin/push/status',
    { method: 'POST', body: JSON.stringify({ endpoint, locale }) }, signal)
  if (!key) return null
  if (!supported()) return { state: apple && !isInstalledApp() ? 'iphone' : 'unsupported', key }
  if (Notification.permission === 'denied') return { state: 'blocked', key }
  return { state: on && Notification.permission === 'granted' ? 'on' : 'off', key }
}

/** Call from the click itself: browsers ask for permission only after the person acts. */
export async function turnOnPush(key: string, locale: Locale): Promise<PushState> {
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
  await fetchApi<null>('/admin/push', { method: 'PUT', body: JSON.stringify({ endpoint, keys, locale }) })
  return 'on'
}

/** The admin address a tapped notification leads to. Anything else is ignored. */
export function onNotificationOpened(open: (path: string) => void) {
  const listener = ({ data }: MessageEvent) => {
    if (data?.type !== 'open-notification' || typeof data.url !== 'string' || !URL.canParse(data.url, location.origin)) return
    const target = new URL(data.url, location.origin)
    if (target.origin === location.origin && /^\/admin(\/|$)/.test(target.pathname)) open(target.pathname + target.search)
  }
  navigator.serviceWorker?.addEventListener('message', listener)
  return () => navigator.serviceWorker?.removeEventListener('message', listener)
}

/** An order number from a notification address, or undefined when the text is not one. */
export function linkedOrder(value: string | null) {
  return value && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : undefined
}

export async function turnOffPush() {
  const device = await subscription()
  if (!device) return
  await fetchApi<null>('/admin/push', { method: 'DELETE', body: JSON.stringify({ endpoint: device.endpoint }) })
  await device.unsubscribe().catch(() => { /* The server sends nothing to this device anymore. */ })
}
