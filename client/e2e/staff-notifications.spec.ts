import { expect, test, type BrowserContext, type Locator, type Page, type Route } from '@playwright/test'
import type { Permission } from '../src/lib/types'
import { answerOrders } from './orders'
import { originalSections } from '../../server/lib/homepage'

const KEY = 'BOrderAlertsPublicKeyForTestsOnly0000000000000000000000000000000000000000000000000000000'
const stats = { online: { orders: 0, total: 0 }, cash: { orders: 0, total: 0 }, settlements: { orders: 0, total: 0 }, lowSizes: 0 }
const base = { items: [], history: [], total: 12, created_at: '2026-01-01 10:00:00', user_name_en: 'Sara', user_name_ar: 'سارة',
  user_email: 'sara@example.test', payment_method: 'online', payment_status: 'paid' }
const orders = [{ ...base, id: 11, status: 'confirmed' }, { ...base, id: 18, status: 'delivered' }]

type Browser = { permission?: NotificationPermission; answer?: NotificationPermission; push?: boolean }

/** Stands in for the browser's permission prompt and push service. Nothing leaves the test. */
async function fakeBrowser(page: Page, { permission = 'default', answer = 'granted', push = true }: Browser = {}) {
  await page.addInitScript(([permission, answer, push]) => {
    const log: string[] = []
    Object.assign(window, { pushLog: log })
    if (!push) {
      delete (window as Partial<typeof window>).PushManager
      return
    }
    // The browser keeps the permission and subscription across reloads.
    const saved = (key: string) => sessionStorage.getItem(`fake-${key}`)
    let state = (saved('permission') ?? permission) as NotificationPermission
    let device: object | null = null
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/test-device',
      options: { applicationServerKey: new Uint8Array(65).buffer },
      toJSON: () => ({ endpoint: subscription.endpoint, keys: { p256dh: 'p256dh-key', auth: 'auth-key' } }),
      unsubscribe: async () => { log.push('unsubscribe'); device = null; sessionStorage.removeItem('fake-device'); return true },
    }
    if (saved('device')) device = subscription
    const pushManager = {
      getSubscription: async () => device,
      subscribe: async () => { log.push('subscribe'); device = subscription; sessionStorage.setItem('fake-device', '1'); return device },
    }
    const registration = { pushManager }
    class FakeNotification { static get permission() { return state } }
    Object.assign(FakeNotification, { requestPermission: async () => {
      log.push('ask')
      state = answer as NotificationPermission
      sessionStorage.setItem('fake-permission', state)
      return state
    } })
    Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true })
    Object.defineProperty(window, 'PushManager', { value: class {}, configurable: true })
    const worker = new EventTarget()
    Object.assign(worker, {
      register: async () => registration,
      getRegistration: async () => device ? registration : undefined,
      ready: Promise.resolve(registration),
    })
    Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true })
  }, [permission, answer, push] as const)
}

async function signIn(page: Page, { permissions, locale = 'en' }: { permissions?: Permission[]; locale?: string } = {}) {
  await page.addInitScript(([user, lang]) => {
    localStorage.setItem('user', user)
    localStorage.setItem('locale', JSON.stringify(lang))
    localStorage.setItem('cookie-consent:v1', 'rejected')
  }, [JSON.stringify(permissions ? { id: 2, role: 'staff', permissions } : { id: 1, role: 'owner' }), locale])
}

/** Answers the admin requests and records what the page sends about this device. */
async function answerAdmin(page: Page, key: string | null = KEY) {
  const sent: { method: string; body: Record<string, unknown> }[] = []
  let on = false
  await page.route(url => url.pathname.startsWith('/api/'), route => route.fulfill({ json: { ok: true, data: [], total: 0 } }))
  await page.route('**/api/admin/stats', route => route.fulfill({ json: { ok: true, data: stats } }))
  await page.route('**/api/admin/orders?*', route => answerOrders(route, orders))
  await page.route(/\/api\/admin\/orders\/\d+$/, route => /\/(11|18)$/.test(route.request().url())
    ? answerOrders(route, orders) : route.fulfill({ status: 404, json: { ok: false, error: 'Order not found' } }))
  await page.route(/\/api\/admin\/push(\/status)?$/, route => {
    const method = route.request().method(), body = route.request().postDataJSON() ?? {}
    sent.push({ method, body })
    if (method === 'PUT') on = true
    if (method === 'DELETE') on = false
    return route.fulfill({ json: { ok: true, data: method === 'POST' ? { key, on: on && !!body.endpoint } : null } })
  })
  return sent
}

/** Hands a tapped notification to the open admin the way the service worker does. */
const tap = (page: Page, path: string) => page.evaluate(path => new Promise<void>(resolve => {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = () => { port1.postMessage(path); resolve() }
  navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'open-notification' }, ports: [port2] }))
}), path)

const line = 'A notification is waiting. Close this to open it.'
const openWaiting = (page: Page) => page.getByRole('button', { name: 'Open notification' })

/** Changes the permissions from another tab. With a token, a colleague signs in there instead. */
const changeUser = (page: Page, permissions: Permission[], token?: string) => page.evaluate(([user, token]) => {
  localStorage.setItem('user', user)
  if (token) localStorage.setItem('token', JSON.stringify(token))
  window.dispatchEvent(new StorageEvent('storage', { key: token ? 'token' : 'user', newValue: token ?? user }))
}, [JSON.stringify({ id: token ? 3 : 2, role: 'staff', permissions }), token] as const)

/** Opens a refund of order 18, which is not in the work queue, and sends it. The server answers when the test says so. */
async function sendRefund(page: Page) {
  await fakeBrowser(page)
  await signIn(page)
  await answerAdmin(page)
  await page.route(/\/api\/admin\/orders(\?.*|\/(11|18))$/, route => answerOrders(route, [orders[0], { ...orders[1], refundable_fils: 12000, upi_status: 'paid' } as typeof orders[1]]))
  let sent = 0
  const request = new Promise<Route>(resolve => page.route('**/api/payment/refund', route => { sent++; resolve(route) }))
  await page.goto('/admin')
  await expect(page.getByText("Today's sales")).toBeVisible()
  await tap(page, '/admin/orders?order=18')
  await openWaiting(page).click()
  const sheet = page.locator('.admin-sheet')
  await fillRefund(sheet)
  return { sheet, refund: await request, count: () => sent }
}

async function fillRefund(sheet: Locator) {
  await sheet.locator('[data-step=refund]').click()
  await sheet.getByLabel('Amount in KWD').fill('3')
  await sheet.getByLabel('Refund method').selectOption('gateway')
  await sheet.getByLabel('Refund note').fill('Late delivery')
  await sheet.getByRole('button', { name: 'Send through uPayments' }).click()
  await sheet.getByRole('button', { name: 'Confirm' }).click()
}

const refundFailure = 'Refund unconfirmed. Check uPayments before trying again.'
const failRefund = (refund: Route) => refund.fulfill({ status: 500, json: { ok: false, error: 'Refund failed' } })

/** Sends a refund of order 11 from the list and closes the order. Setting `list.answer` replaces the answers to later reads. */
async function refundFromList(page: Page, permissions?: Permission[]) {
  await fakeBrowser(page)
  await signIn(page, { permissions })
  await answerAdmin(page)
  const list: { answer?: (route: Route) => unknown } = {}
  await page.route(/\/api\/admin\/orders(\?.*|\/11)$/, route => list.answer ? list.answer(route)
    : answerOrders(route, [{ ...orders[0], refundable_fils: 12000, upi_status: 'paid' } as typeof orders[0]]))
  const request = new Promise<Route>(resolve => page.route('**/api/payment/refund', resolve))
  await page.goto('/admin/orders')
  await page.locator('[data-order="11"]').click()
  const sheet = page.locator('.admin-sheet')
  await fillRefund(sheet)
  const refund = await request
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(sheet).toHaveCount(0)
  return { refund, list }
}

/** Opens Orders with the real service worker. The page can be suspended, and the windows that the worker opens or focuses are recorded. */
async function startWorker(page: Page, context: BrowserContext) {
  // A suspended page receives its messages only when it runs again.
  await page.addInitScript(() => {
    const held: MessageEvent[] = []
    let suspended = false
    navigator.serviceWorker.addEventListener('message', event => {
      if (!suspended) return
      event.stopImmediatePropagation()
      held.push(event)
    })
    Object.assign(window, { suspend: (value: boolean, newestFirst: boolean) => {
      suspended = value
      for (const { data, ports } of newestFirst ? held.splice(0).reverse() : held.splice(0)) navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data, ports: [...ports] }))
    } })
  })
  const suspend = (value: boolean, newestFirst = false) => page.evaluate(([value, newestFirst]) =>
    (window as unknown as { suspend: (value: boolean, newestFirst: boolean) => void }).suspend(value, newestFirst), [value, newestFirst] as const)
  await page.goto('/admin/orders')
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  const started = context.waitForEvent('serviceworker')
  await page.evaluate(async () => {
    const controlled = new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve))
    await navigator.serviceWorker.register('/admin-sw.js', { scope: '/admin' })
    await controlled
  })
  const worker = await started
  // Headless Chromium shows no notifications, so the worker records them. A real push service is never contacted.
  await worker.evaluate(() => {
    const shown: unknown[] = []
    Object.assign(self, { shown })
    const { registration } = self as unknown as ServiceWorkerGlobalScope
    registration.showNotification = async (title, options) => { shown.push({ title, ...options }) }
    const { clients } = self as unknown as ServiceWorkerGlobalScope
    clients.openWindow = async url => { shown.push({ opened: url }); return null }
    // Only a real tap may focus a window.
    WindowClient.prototype.focus = async function () { shown.push('focused'); return this }
  })
  const shown = () => worker.evaluate(() => (self as unknown as { shown: unknown[] }).shown)
  /** Sends a browser event to the worker. */
  const deliver = (type: 'push' | 'notificationclick', data: object) => worker.evaluate(([type, data]) => {
    const event = type === 'push' ? new PushEvent('push', { data: JSON.stringify(data) }) : Object.assign(new Event(type), { notification: { data, close() {} } })
    Object.defineProperty(event, 'waitUntil', { value() {} })
    self.dispatchEvent(event)
  }, [type, data] as const)
  return { deliver, shown, suspend }
}

const log = (page: Page) => page.evaluate(() => (window as unknown as { pushLog: string[] }).pushLog)

test.beforeEach(async ({ page, baseURL }) => {
  await page.context().route(url => url.protocol.startsWith('http') && url.origin !== baseURL, route => route.abort())
})

test('staff turn store notifications on and off for this device, and the browser asks only after the tap', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  const sent = await answerAdmin(page)
  await page.goto('/admin/orders')
  await page.getByRole('link', { name: 'Today', exact: true }).click()
  const main = page.getByRole('main')
  const toggle = main.getByRole('switch', { name: 'Store notifications' })
  await expect(toggle).not.toBeChecked()
  await expect(toggle).toHaveAccessibleDescription(/^Turn on notifications for this device only\. You get a notification when an order is confirmed/)
  expect(await log(page)).toEqual([])

  // At the end of a short page, a shorter help text would scroll the page and move the switch.
  await page.setViewportSize({ width: 390, height: 520 })
  await toggle.focus()
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  const before = await toggle.boundingBox()
  await page.keyboard.press('Space')
  await expect(toggle).toBeChecked()
  await expect(toggle).toHaveAccessibleDescription('Notifications are on for this device.')
  await expect(toggle).toBeFocused()
  expect(await toggle.boundingBox()).toEqual(before)
  expect(await log(page)).toEqual(['ask', 'subscribe'])
  expect(sent.find(request => request.method === 'PUT')?.body).toEqual({
    endpoint: 'https://fcm.googleapis.com/fcm/send/test-device', keys: { p256dh: 'p256dh-key', auth: 'auth-key' }, locale: 'en' })

  await page.reload()
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  expect(sent.find(request => request.method === 'DELETE')?.body).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/test-device' })
  // The browser keeps its subscription, so a late answer cannot remove one that someone else just turned on.
  expect(await log(page)).toEqual([])

  // Another tab turned it on. Coming back to this one shows that.
  await page.evaluate(() => fetch('/api/admin/push', { method: 'PUT', body: '{}' }))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(toggle).toBeChecked()
})

test('a switch that is on sends the new language to the server', async ({ page }) => {
  await fakeBrowser(page, { permission: 'granted' })
  await signIn(page, { locale: 'ar' })
  const sent = await answerAdmin(page)
  await page.goto('/admin')
  const toggle = page.getByRole('switch', { name: 'إشعارات المتجر' })
  await toggle.click()
  await expect(toggle).toHaveAccessibleDescription('الإشعارات مفعّلة على هذا الجهاز.')
  expect(sent.find(request => request.method === 'PUT')?.body.locale).toBe('ar')
  await page.getByRole('button', { name: /التبديل إلى الإنجليزية/ }).first().click()
  await expect(page.getByRole('switch', { name: 'Store notifications' })).toBeChecked()
  const language = () => sent.filter(request => request.method === 'POST').at(-1)?.body
  await expect.poll(language).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/test-device', locale: 'en' })
  // The language can change on any screen.
  await page.getByRole('link', { name: 'Orders', exact: true }).first().click()
  await page.getByRole('button', { name: /Switch to Arabic/ }).first().click()
  await expect.poll(language).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/test-device', locale: 'ar' })
})

test('the switch stays on when the browser cannot find the device to turn off', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  const sent = await answerAdmin(page)
  await page.goto('/admin')
  const toggle = page.getByRole('switch', { name: 'Store notifications' })
  await toggle.click()
  await expect(toggle).toBeChecked()
  await page.evaluate(() => {
    const { serviceWorker } = navigator, find = serviceWorker.getRegistration
    serviceWorker.getRegistration = () => { serviceWorker.getRegistration = find; return Promise.reject(new Error('Lookup failed')) }
  })
  await toggle.click()
  await expect(page.getByRole('alert').filter({ hasText: 'Could not save.' })).toBeVisible()
  await expect(toggle).toBeChecked()
  expect(sent.filter(request => request.method === 'DELETE')).toEqual([])
})

test('a permission answered after someone else signs in does not turn on their notifications', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  await page.addInitScript(() => localStorage.setItem('token', '"first"'))
  const sent = await answerAdmin(page)
  await page.goto('/admin')
  await page.evaluate(() => {
    Notification.requestPermission = () => new Promise(resolve => { Object.assign(window, { allow: () => resolve('granted') }) })
  })
  await page.getByRole('switch', { name: 'Store notifications' }).click()
  await page.evaluate(() => {
    localStorage.setItem('token', '"second"')
    ;(window as unknown as { allow: () => void }).allow()
  })
  await expect(page.getByRole('alert').filter({ hasText: 'Could not save.' })).toBeVisible()
  expect(sent.filter(request => request.method === 'PUT')).toEqual([])
})

test('staff who leave Today while the switch saves see the result when they return', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  await answerAdmin(page)
  let save!: () => void
  const held = new Promise<void>(resolve => { save = resolve })
  await page.route('**/api/admin/push', async route => { await held; await route.fallback() })
  await page.goto('/admin')
  const toggle = page.getByRole('switch', { name: 'Store notifications' })
  const saving = page.waitForRequest('**/api/admin/push')
  await toggle.click()
  await saving
  await page.getByRole('link', { name: 'Orders', exact: true }).first().click()
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  await page.route('**/api/admin/push/status', route => route.abort())
  await page.getByRole('link', { name: 'Today', exact: true }).first().click()
  await expect(page.getByText("Today's sales")).toBeVisible()
  // Until the server answers, the switch could show the state from before the change.
  await expect(toggle).toHaveCount(0)
  save()
  await expect(page.getByRole('alert').filter({ hasText: 'Failed to load data' })).toBeVisible()
  await page.unroute('**/api/admin/push/status')
  await page.getByRole('main').getByRole('button', { name: 'Retry' }).click()
  await expect(toggle).toBeChecked()
  await expect(toggle).toBeFocused()
})

test('a failed status read offers Retry instead of an old state', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  await answerAdmin(page)
  const status = '**/api/admin/push/status'
  let first!: () => void
  const asked = new Promise<void>(resolve => { first = resolve })
  // The first read never answers. Coming back to the window starts another one, which fails.
  await page.route(status, () => first())
  await page.goto('/admin')
  await asked
  await page.unroute(status)
  await page.route(status, route => route.fulfill({ status: 503, json: { ok: false, error: 'Unavailable' } }))
  const back = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await back()
  const main = page.getByRole('main')
  const retry = main.getByRole('button', { name: 'Retry' }), problem = main.getByRole('alert').filter({ hasText: 'Failed to load data' })
  await expect(problem).toBeVisible()
  await retry.focus()
  const again = page.waitForResponse(status)
  await page.keyboard.press('Enter')
  await again
  await expect(problem).toBeVisible()
  await expect(retry).toBeFocused()

  await page.unroute(status)
  await page.keyboard.press('Enter')
  const toggle = main.getByRole('switch', { name: 'Store notifications' })
  await expect(toggle).toBeFocused()
  await toggle.click()
  await expect(toggle).toBeChecked()
  // Another tab can have changed it since, so the switch must not stay on.
  await page.route(status, route => route.fulfill({ status: 503, json: { ok: false, error: 'Unavailable' } }))
  await back()
  await expect(retry).toBeFocused()
  await expect(toggle).toHaveCount(0)

  // The browser can also fail to look up the device.
  await page.unroute(status)
  await page.keyboard.press('Enter')
  await expect(toggle).toBeChecked()
  await page.evaluate(() => { navigator.serviceWorker.getRegistration = () => Promise.reject(new DOMException('Aborted', 'AbortError')) })
  await back()
  await expect(problem).toBeVisible()
  await expect(retry).toBeFocused()
  await expect(toggle).toHaveCount(0)
})

test('a refused or blocked permission leaves the switch off, in place and focused', async ({ page }) => {
  await fakeBrowser(page, { answer: 'denied' })
  await signIn(page)
  const sent = await answerAdmin(page)
  await page.goto('/admin')
  const toggle = page.getByRole('switch', { name: 'Store notifications' })
  const before = await toggle.boundingBox()
  await toggle.focus()
  await page.keyboard.press('Space')
  await expect(toggle).toHaveAccessibleDescription('Notifications are blocked. Allow notifications for this site in your browser or phone settings.')
  await expect(toggle).not.toBeChecked()
  await expect(toggle).toHaveAttribute('aria-disabled', 'true')
  await expect(toggle).toBeFocused()
  expect(await toggle.boundingBox()).toEqual(before)
  await page.keyboard.press('Space')
  expect(await log(page)).toEqual(['ask'])
  expect(sent.filter(request => request.method !== 'POST')).toEqual([])
})

test.describe('on an iPhone outside the app', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1' })

  test('staff learn to add the app to the Home Screen', async ({ page }) => {
    await fakeBrowser(page)
    await page.addInitScript(() => { navigator.serviceWorker.getRegistration = () => Promise.reject(new DOMException('Lookup failed', 'InvalidStateError')) })
    await signIn(page, { locale: 'ar' })
    await answerAdmin(page)
    await page.goto('/admin')
    const main = page.getByRole('main')
    await expect(main.getByText('على iPhone، لا تعمل الإشعارات إلا في التطبيق.', { exact: false })).toBeVisible()
    await expect(main.getByText('غير متاحة')).toBeVisible()
    await expect(main.getByRole('switch')).toHaveCount(0)
    await main.getByRole('button', { name: 'تثبيت التطبيق' }).click()
    await expect(page.getByRole('dialog', { name: 'تثبيت تطبيق إدارة المتجر' })).toBeVisible()
  })
})

test('a browser without notifications says so, and a server without keys shows nothing', async ({ page }) => {
  await fakeBrowser(page, { push: false })
  await signIn(page)
  await answerAdmin(page)
  await page.goto('/admin')
  await expect(page.getByText('This browser does not support notifications. Open the admin in another browser.')).toBeVisible()
  await expect(page.getByRole('main').getByRole('button', { name: 'Install app' })).toHaveCount(0)

  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await answerAdmin(page, null)
  await page.reload()
  await expect(page.getByText('Pending settlements')).toBeVisible()
  await expect(page.getByText('Store notifications')).toHaveCount(0)
})

test('a notification opens its order, also one outside the work queue, and closing it keeps it closed', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page, { permissions: ['view_orders'] })
  await answerAdmin(page)
  await page.goto('/admin')
  await expect(page.getByText("Today's sales")).toBeVisible()
  await tap(page, '/admin/orders?order=18')
  // Nothing opens until staff ask for it.
  await expect(openWaiting(page)).toBeFocused()
  await expect(page).toHaveURL(/\/admin$/)
  await page.keyboard.press('Enter')
  const sheet = page.locator('.admin-sheet')
  await expect(sheet.getByRole('heading', { name: 'Order #18' })).toBeFocused()
  await expect(openWaiting(page)).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(page).toHaveURL(/\/admin\/orders$/)
  await page.goBack()
  await expect(page.getByText("Today's sales")).toBeVisible()
  await page.goForward()
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  await expect(sheet).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  await expect(sheet).toHaveCount(0)

  await tap(page, '/admin/orders?order=11')
  await openWaiting(page).click()
  await expect(sheet.getByRole('heading', { name: 'Order #11' })).toBeVisible()
  // A second notification about the open order waits too, because a new state can remove a form that staff are filling in.
  const visits = await page.evaluate(() => history.length)
  await page.route(/\/api\/admin\/orders(\?.*|\/11)$/, route => answerOrders(route, [{ ...orders[0], status: 'delivery_failed' }]))
  await tap(page, '/admin/orders?order=11')
  await expect(sheet.getByText(line)).toBeVisible()
  await expect(sheet.getByText('Delivery failed')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(openWaiting(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(sheet.getByText('Delivery failed').first()).toBeVisible()
  await expect(page).toHaveURL(/\?order=11$/)
  expect(await page.evaluate(() => history.length)).toBe(visits)
})

test('a manual order keeps its products and notes when a notification opens an order', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  await answerAdmin(page)
  await page.route('**/api/admin/orders/draft/options', route => route.fulfill({ json: { ok: true, data: { users: [], products: [{ id: 3, name_en: 'Oud', price: 10 }], variants: [] } } }))
  await page.goto('/admin/orders')
  const manual = page.getByRole('button', { name: 'Manual order' }), sheet = page.locator('.admin-sheet')
  const product = sheet.getByRole('combobox', { name: 'Product 1' }), notes = sheet.getByRole('textbox', { name: 'Notes (optional)' })
  await manual.click()
  await product.selectOption('3')
  await notes.fill('Gift wrap')
  await tap(page, '/admin/orders?order=404')
  await expect(sheet.getByText(line)).toBeVisible()
  await expect(notes).toBeFocused()
  // Only the newest notification waits.
  await tap(page, '/admin/orders?order=18')
  await page.keyboard.press('Escape')
  await expect(openWaiting(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(sheet.getByRole('heading', { name: 'Order #18' })).toBeFocused()
  await expect(openWaiting(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await manual.click()
  await expect(product).toHaveValue('3')
  await expect(notes).toHaveValue('Gift wrap')

  // With no sheet open, the order still waits for staff.
  await page.keyboard.press('Escape')
  await tap(page, '/admin/orders?order=11')
  await openWaiting(page).click()
  await expect(sheet.getByRole('heading', { name: 'Order #11' })).toBeFocused()
  await page.keyboard.press('Escape')
  await manual.click()
  await expect(product).toHaveValue('3')
  await expect(notes).toHaveValue('Gift wrap')
})

test('staff can close an order while its refund is being sent and a notification waits', async ({ page }) => {
  const { sheet, refund, count } = await sendRefund(page)
  await tap(page, '/admin/orders?order=11')
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(sheet).toHaveCount(0)
  const read = page.waitForResponse('**/api/admin/orders?*')
  await refund.fulfill({ json: { ok: true, data: null } })
  await expect(page.getByRole('main').getByRole('heading', { name: 'Orders', exact: true })).toBeVisible()
  await read
  await expect(openWaiting(page)).toBeFocused()
  await openWaiting(page).click()
  await expect(sheet.getByRole('heading', { name: 'Order #11' })).toBeFocused()
  expect(count()).toBe(1)
})

test('a failed refund stays on the screen when staff open a waiting notification', async ({ page }) => {
  const { sheet, refund } = await sendRefund(page)
  const text = 'Refund unconfirmed. Check uPayments before trying again.'
  await tap(page, '/admin/orders?order=11')
  await refund.fulfill({ status: 500, json: { ok: false, error: 'Refund failed' } })
  await expect(sheet.getByRole('alert')).toHaveText(text)
  await expect(sheet.getByText(line)).toBeVisible()
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  const failure = page.getByRole('main').getByRole('alert')
  await expect(failure).toHaveText(`Order 18: ${text}`)
  await openWaiting(page).click()
  await expect(sheet.getByRole('heading', { name: 'Order #11' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(failure).toHaveText(`Order 18: ${text}`)
  await page.getByRole('button', { name: 'Refresh orders' }).click()
  await expect(failure).toHaveCount(0)
})

test('a refund that fails after staff close the order names the order', async ({ page }) => {
  const { sheet, refund } = await sendRefund(page)
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  const read = page.waitForResponse('**/api/admin/orders?*')
  await refund.abort('connectionreset')
  await read
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Order 18: Refund unconfirmed. Check uPayments before trying again.')
})

test('a wallet alert leaves the open screen and a waiting order as they are', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  await answerAdmin(page)
  await page.goto('/admin/orders')
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  await tap(page, '/admin?alert=wallet')
  await tap(page, '/admin/orders?order=18')
  await tap(page, '/admin?alert=wallet')
  await openWaiting(page).click()
  await expect(page.locator('.admin-sheet').getByRole('heading', { name: 'Order #18' })).toBeVisible()
  await tap(page, '/admin?alert=wallet')
  // Nothing on the screen shows that the alert arrived.
  await page.waitForTimeout(300)
  await expect(page.locator('.admin-sheet').getByText(line)).toHaveCount(0)
  await expect(page).toHaveURL(/\/admin\/orders\?order=18$/)
})

test('a message about a missing order does not stay beside another order', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  await answerAdmin(page)
  await page.goto('/admin')
  await expect(page.getByText("Today's sales")).toBeVisible()
  await tap(page, '/admin/orders?order=11')
  await openWaiting(page).click()
  const sheet = page.locator('.admin-sheet'), missing = page.getByText('Order 404 was not found.')
  await expect(sheet.getByRole('heading', { name: 'Order #11' })).toBeVisible()
  await tap(page, '/admin/orders?order=404')
  await page.keyboard.press('Escape')
  await openWaiting(page).click()
  await expect(missing).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/orders$/)
  await page.goBack()
  await expect(page.getByText("Today's sales")).toBeVisible()
  await page.goForward()
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  await expect(missing).toHaveCount(0)
})

test('an order that no longer exists or a broken number still shows the orders', async ({ page }) => {
  await signIn(page)
  await answerAdmin(page)
  await page.goto('/admin/orders?order=404')
  await expect(page.getByText('Order 404 was not found.')).toBeVisible()
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/orders$/)
  for (const number of ['abc', '0', '-1', '1e3', '99999999999']) {
    await page.goto(`/admin/orders?order=${number}`)
    await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
    await expect(page.locator('.admin-sheet')).toHaveCount(0)
  }
})

test('staff who cannot view orders never load the linked order', async ({ page }) => {
  await signIn(page, { permissions: ['create_manual_orders'] })
  await answerAdmin(page)
  const reads: string[] = []
  page.on('request', request => { if (/\/api\/admin\/orders\/18$/.test(request.url())) reads.push(request.url()) })
  await page.goto('/admin/orders?order=18')
  await expect(page.getByRole('button', { name: 'Manual order' })).toBeVisible()
  await expect(page.locator('.admin-sheet')).toHaveCount(0)
  expect(reads).toEqual([])
})

test('a notification opens an order that staff could not view before', async ({ page }) => {
  await fakeBrowser(page)
  // Only the first load may set the account, because the owner changes its permissions below.
  await page.addInitScript(() => {
    localStorage.setItem('locale', '"en"')
    localStorage.setItem('cookie-consent:v1', 'rejected')
    if (!localStorage.getItem('user')) localStorage.setItem('user', JSON.stringify({ id: 2, role: 'staff', permissions: ['create_manual_orders'] }))
  })
  await answerAdmin(page)
  await page.goto('/admin/orders?order=18')
  await expect(page.getByRole('button', { name: 'Manual order' })).toBeVisible()
  await tap(page, '/admin/orders?order=18')
  // Nothing on the screen shows that the notification arrived.
  await page.waitForTimeout(300)
  await expect(openWaiting(page)).toHaveCount(0)
  await changeUser(page, ['create_manual_orders', 'view_orders'])
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  await expect(page.locator('.admin-sheet')).toHaveCount(0)
  await openWaiting(page).click()
  await expect(page.locator('.admin-sheet').getByRole('heading', { name: 'Order #18' })).toBeFocused()
})

test('after login, staff return to the order from the notification', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cookie-consent:v1', 'rejected'))
  await answerAdmin(page)
  await page.route('**/api/auth/login', route => route.fulfill({ json: { ok: true, data: { user: { id: 1, role: 'owner', name_en: 'Sam' }, token: 'fresh' } } }))
  await page.goto('/admin/orders?order=18&lang=en')
  await expect(page).toHaveURL(/\/login\?redirect=%2Fadmin%2Forders%3Forder%3D18$/)
  await page.getByLabel('Email').fill('sam@example.test')
  await page.getByRole('textbox', { name: 'Password' }).fill('correct horse')
  await page.getByRole('button', { name: 'Log In' }).click()
  await expect(page.locator('.admin-sheet').getByRole('heading', { name: 'Order #18' })).toBeVisible()

  await page.evaluate(() => localStorage.clear())
  await page.goto('/admin?alert=wallet')
  await expect(page).toHaveURL(/\/login\?redirect=%2Fadmin$/)

  // Other admin screens keep the plain login address.
  await page.goto('/admin/orders?order=abc')
  await expect(page).toHaveURL(/\/login$/)
})

test('the service worker shows the notification, leads only into the admin and keeps nothing', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright supports service workers in Chromium only.')
  await signIn(page)
  await answerAdmin(page)
  const { deliver, shown, suspend } = await startWorker(page, context)
  const push = async (data: object) => { await deliver('push', data); return shown() }

  expect(await push({ title: 'تم تأكيد الطلب', body: 'الطلب رقم 11', locale: 'ar', tag: 'alert-1', url: '/admin/orders?order=11' })).toEqual([
    { title: 'تم تأكيد الطلب', body: 'الطلب رقم 11', lang: 'ar', dir: 'rtl', tag: 'alert-1', icon: '/admin-app/icon-192.png', data: { url: '/admin/orders?order=11' } }])
  const [, wallet] = await push({ title: 'Low Armada wallet balance', body: 'Top up the wallet.', locale: 'en', tag: 'alert-2', url: 'https://example.test/admin' })
  expect(wallet).toMatchObject({ title: 'Low Armada wallet balance', lang: 'en', dir: 'ltr', data: { url: '/admin' } })

  // A wallet alert only brings the open admin to the front.
  await deliver('notificationclick', { url: '/admin?alert=wallet' })
  await expect.poll(async () => (await shown()).slice(2)).toEqual(['focused'])
  await expect(page).toHaveURL(/\/admin\/orders$/)
  await expect(openWaiting(page)).toHaveCount(0)

  // Tapping an order notification hands its address to the open admin.
  await deliver('notificationclick', { url: '/admin/orders?order=11' })
  await openWaiting(page).click()
  await expect(page.locator('.admin-sheet').getByRole('heading', { name: 'Order #11' })).toBeVisible()
  expect(await page.evaluate(() => caches.keys())).toEqual([])

  // A suspended admin answers late. A new window could replace it and lose what staff entered.
  await page.keyboard.press('Escape')
  await suspend(true)
  await deliver('notificationclick', { url: '/admin/orders?order=18' })
  await expect.poll(async () => (await shown()).slice(2)).toEqual(['focused', 'focused', 'focused'])
  await suspend(false)
  await openWaiting(page).click()
  await expect(page.locator('.admin-sheet').getByRole('heading', { name: 'Order #18' })).toBeVisible()

  // The offline page cannot open an order, so it only comes to the front.
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'No internet connection' })).toBeVisible()
  await deliver('notificationclick', { url: '/admin/orders?order=18' })
  await expect.poll(async () => (await shown()).slice(2)).toEqual(['focused', 'focused', 'focused', 'focused'])

  // Staff can open the admin with capital letters in its address.
  await context.setOffline(false)
  await page.goto('/Admin/Orders')
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  await deliver('notificationclick', { url: '/admin/orders?order=18' })
  await openWaiting(page).click()
  await expect(page.locator('.admin-sheet').getByRole('heading', { name: 'Order #18' })).toBeVisible()

  // A new window opens only when no admin is open.
  await page.goto('about:blank')
  await deliver('notificationclick', { url: '/admin/orders?order=18' })
  await expect.poll(async () => (await shown()).at(-1)).toEqual({ opened: '/admin/orders?order=18' })
})

test('a late answer to an older notification does not replace the newer one', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright supports service workers in Chromium only.')
  await signIn(page)
  await answerAdmin(page)
  const { deliver, shown, suspend } = await startWorker(page, context)
  const sheet = page.locator('.admin-sheet')
  await page.locator('[data-order="11"]').click()
  await expect(sheet.getByRole('heading', { name: 'Order #11' })).toBeVisible()
  await suspend(true)
  await deliver('notificationclick', { url: '/admin/orders?order=11' })
  await deliver('notificationclick', { url: '/admin/orders?order=18' })
  await expect.poll(shown).toEqual(['focused', 'focused'])
  await suspend(false, true)
  await expect(sheet.getByText(line)).toBeVisible()
  // Nothing on the screen shows whether the older address arrived.
  await page.waitForTimeout(500)
  await page.keyboard.press('Escape')
  await openWaiting(page).click()
  await expect(sheet.getByRole('heading', { name: 'Order #18' })).toBeVisible()
  await expect(page).toHaveURL(/\?order=18$/)
})

// Every admin screen with a form: what staff do to reach the field, the field, and what they enter.
const both = (ar: string, en: string) => ({ ar, en })
const menuLink = { ...both('الكل', 'Shop all'), url: '/products' }, menuGroup = { ...both('المتجر', 'Collections'), items: [menuLink] }
const home = { slug: 'home', kind: 'home', live: true, revision: 1, search: null, image: null, updated: null, publishedBy: null, draft: null,
  published: originalSections(), canRestore: false }
const press = (name: string) => (page: Page) => page.getByRole('button', { name, exact: true }).click()
const labelled = (name: string) => (main: Locator) => main.getByLabel(name, { exact: true })
const forms: { path: string; reach?: (page: Page) => Promise<void>; field: (main: Locator) => Locator; value?: string; answers?: Record<string, unknown> }[] = [
  { path: 'staff', reach: press('Add staff member'), field: labelled('Name') },
  { path: 'blog', reach: press('New Post'), field: main => main.getByPlaceholder('Title (EN) *') },
  { path: 'categories', reach: press('Add Category'), field: main => main.getByPlaceholder('Name (EN) *') },
  { path: 'partners', reach: press('Add partner'), field: labelled('Name') },
  { path: 'settings', field: main => main.locator('textarea[name=shipping_en]'), answers: { '/api/settings': { deliveryFee: 3, freeDeliveryThreshold: 20,
    cashOrderLimit: 100, returnDays: 7, deliveryEstimate: both('اليوم', 'Today'), shipping: both('', ''), returns: both('', ''), popularSearches: [],
    announcement: { enabled: false, ...both('', ''), link: '' }, whatsapp: '+96512345678', phone: '+96512345678', homepageVideoEnabled: true } } },
  { path: 'documents', reach: press('Upload a document'), field: main => main.getByRole('textbox', { name: 'English title' }), answers: { '/api/admin/documents': { documents: [], products: [] } } },
  { path: 'library', reach: press('Add a book'), field: labelled('English title'), answers: { '/api/admin/library': { books: [] } } },
  { path: 'instagram', field: main => main.getByPlaceholder('https://www.instagram.com/p/ABC123/') },
  { path: 'coupons', reach: press('Add discount code'), field: labelled('Discount code'), value: 'EID' },
  { path: 'sales', reach: press('Add sale'), field: labelled('Name'), answers: { '/api/admin/sales': { products: [], sales: [], targets: [] } } },
  { path: 'products', reach: page => page.getByRole('button', { name: /^Oud/ }).click(), field: main => main.getByRole('spinbutton', { name: 'Stock' }), value: '7',
    answers: { '/api/admin/products': [{ id: 1, name_en: 'Oud', name_ar: 'عود', sku: 'OUD', price: 4, stock: 0, has_variants: true, details_version: 1,
      sizes: [{ id: 10, product_id: 1, name_en: '50 ml', name_ar: '٥٠ مل', sku: 'S10', stock: 3, price: 4 }] }] } },
  { path: 'products/new', field: labelled('SKU'), answers: { '/api/admin/documents': { documents: [], products: [] } } },
  { path: 'homepage', field: labelled('Title · English'), answers: { '/api/admin/homepage': home, '/api/admin/homepage/items': { rows: [], reviews: [], reviewCount: 0 } } },
  { path: 'pages?create', field: labelled('Page link'), value: 'eid', answers: { '/api/admin/pages': [home] } },
  { path: 'pages/eid', field: labelled('Title · English'), answers: { '/api/admin/pages/eid': { ...home, slug: 'eid', kind: 'campaign',
    search: { title: both('العيد', 'Eid'), description: both('', '') } }, '/api/admin/homepage/items': { rows: [], reviews: [], reviewCount: 0 } } },
  { path: 'policies/shipping', field: main => main.getByRole('textbox', { name: 'Shipping, English' }), answers: {
    '/api/settings': { deliveryFee: 3, cashOrderLimit: 100, returnDays: 14, popularSearches: [], announcement: { enabled: false }, deliveryEstimate: both('اليوم', 'Today') },
    '/api/admin/policies': [{ slug: 'shipping', revision: 0, draft: both('<p>نص</p>', '<p>Text</p>'), published: null, updated: null, publishedBy: null }] } },
  { path: 'menu', field: labelled('English label'), answers: { '/api/admin/menu': { revision: 1, menu: { header: [menuGroup], mega: [menuGroup], footer: [menuGroup] }, pages: [menuLink] } } },
  { path: 'customers', field: main => main.getByRole('searchbox') },
  { path: 'order-source-report', field: labelled('From (Kuwait time)'), value: '2026-12-02' },
  { path: 'partner-report', field: labelled('From (Kuwait time)'), value: '2026-12-02' },
]
for (const { path, reach, field, value = 'Mariam', answers = {} } of forms) {
  test(`a notification keeps what staff entered on /admin/${path}`, async ({ page }) => {
    await fakeBrowser(page)
    await signIn(page)
    await answerAdmin(page)
    for (const [address, data] of Object.entries(answers)) await page.route(url => url.pathname === address, route => route.fulfill({ json: { ok: true, data, total: 1 } }))
    await page.goto(`/admin/${path}`)
    await reach?.(page)
    const main = page.getByRole('main'), entry = field(main), address = page.url()
    await entry.fill(value)
    await entry.focus()
    await tap(page, '/admin/orders?order=18')
    await expect(openWaiting(page)).toBeVisible()
    await expect(entry).toBeFocused()
    await expect.poll(() => entry.evaluate(element => element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element.value : element.textContent)).toBe(value)
    // The search on the customers screen keeps its text in the address.
    if (path !== 'customers') expect(page.url()).toBe(address)
    await openWaiting(page).click()
    // Some screens ask first, as they do for a menu link.
    const heading = page.locator('.admin-sheet').getByRole('heading', { name: 'Order #18' }), question = page.getByRole('dialog').getByRole('button', { name: /^(Confirm|Leave|Discard)$/ })
    await expect(heading.or(question)).toBeVisible()
    if (await question.isVisible()) await question.click()
    await expect(heading).toBeVisible()
  })
}

for (const start of ['the top', 'further down']) test(`a field at the bottom of the screen stays in view when a notification arrives with the page at ${start}`, async ({ page, context }) => {
  await fakeBrowser(page)
  await signIn(page)
  await answerAdmin(page)
  await page.goto('/admin/staff')
  await page.getByRole('button', { name: 'Add staff member' }).click()
  const main = page.getByRole('main'), field = main.getByLabel('Password', { exact: true }), tabs = page.locator('.admin-tabs')
  await page.setViewportSize({ width: 390, height: 844 })
  await field.fill('Mariam')
  await page.evaluate(() => scrollTo(0, 0))
  // The field ends just above the tabs, either as the page opens or after scrolling.
  const box = (await field.boundingBox())!, bar = (await tabs.boundingBox())!.height
  await page.setViewportSize({ width: 390, height: Math.ceil(box.y + box.height + bar) + (start === 'the top' ? 4 : -60) })
  if (start !== 'the top') await page.evaluate(() => scrollTo(0, 64))
  const inView = async () => {
    const [at, top, bottom] = [(await field.boundingBox())!, (await openWaiting(page).boundingBox())!, (await tabs.boundingBox())!]
    return at.y >= top.y + top.height && at.y + at.height <= bottom.y + 1
  }
  expect(await page.evaluate(() => scrollY)).toBe(start === 'the top' ? 0 : 64)
  await tap(page, '/admin/orders?order=18')
  await expect(openWaiting(page)).toBeVisible()
  await expect.poll(inView).toBe(true)
  await context.setOffline(true)
  await expect(page.getByText(/^Offline/)).toBeVisible()
  await expect.poll(inView).toBe(true)
  await expect(field).toBeFocused()
})

test('a notification waits while staff choose the orders of a settlement', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  await answerAdmin(page)
  await page.route(/\/api\/admin\/orders\?/, route => answerOrders(route,
    orders.map(order => ({ ...order, status: 'delivered', payment_method: 'cash_on_delivery', settlement_status: 'pending' }))))
  await page.goto('/admin/orders?view=settlement')
  await page.getByRole('button', { name: 'Record several' }).click()
  const sheet = page.locator('.admin-sheet'), choice = sheet.getByRole('checkbox', { name: /#18/ })
  await choice.focus()
  await page.keyboard.press('Space')
  await tap(page, '/admin/orders?order=11')
  await expect(sheet.getByText(line)).toBeVisible()
  await expect(choice).toBeChecked()
  await expect(choice).toBeFocused()
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(openWaiting(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(sheet.getByRole('heading', { name: 'Order #11' })).toBeVisible()
})

test('a failed refund stays on the screen when the list cannot load, and after Retry', async ({ page }) => {
  const { refund, list } = await refundFromList(page)
  const main = page.getByRole('main')
  list.answer = route => route.fulfill({ status: 429, json: { ok: false, error: 'Too many requests' } })
  await failRefund(refund)
  await expect(main.getByText('Too many requests')).toBeVisible()
  await expect(main.getByText(`Order 11: ${refundFailure}`)).toBeVisible()
  list.answer = undefined
  await main.getByRole('button', { name: 'Retry' }).click()
  await expect(page.locator('[data-order="11"]')).toBeVisible()
  await expect(main.getByText(refundFailure)).toBeVisible()
  await main.getByRole('button', { name: 'Refresh orders' }).click()
  await expect(main.getByText(refundFailure)).toHaveCount(0)
})

test('a search that staff typed before a refund failed does not clear the failure', async ({ page }) => {
  await page.clock.install()
  const { refund, list } = await refundFromList(page)
  const main = page.getByRole('main')
  await page.clock.pauseAt(Date.now() + 60_000)
  await main.getByRole('searchbox').fill('11')
  // The read after the failure gets no answer before the search replaces it.
  list.answer = () => { list.answer = undefined }
  await failRefund(refund)
  await expect(main.getByText(refundFailure)).toBeVisible()
  const searched = page.waitForResponse(response => response.request().headers()['x-order-search'] === '11')
  await page.clock.runFor(300)
  await searched
  await expect(main.getByText('1 order found')).toBeVisible()
  await expect(main.getByText(refundFailure)).toBeVisible()
})

for (const late of [false, true]) {
  test(`a refund that fails ${late ? 'after' : 'before'} staff lose access to orders stays hidden until they regain it`, async ({ page }) => {
    const permissions: Permission[] = ['view_orders', 'create_manual_orders', 'record_payments_and_refunds']
    const { refund } = await refundFromList(page, permissions)
    const main = page.getByRole('main'), failure = main.getByText(refundFailure)
    if (!late) {
      await failRefund(refund)
      await expect(failure).toBeVisible()
    }
    await changeUser(page, ['create_manual_orders'])
    await expect(main.getByRole('searchbox')).toHaveCount(0)
    if (late) {
      const answered = page.waitForResponse('**/api/payment/refund')
      await failRefund(refund)
      await answered
      // Nothing on the screen shows that the hidden failure arrived.
      await page.waitForTimeout(500)
    }
    await expect(page.getByRole('button', { name: 'Manual order' })).toBeVisible()
    await expect(failure).toHaveCount(0)
    await changeUser(page, permissions)
    await expect(failure).toBeVisible()
  })
}

test('a notification waits until its order opens, also when staff stay with their unsaved changes', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  await answerAdmin(page)
  await page.goto('/admin/coupons')
  const code = page.getByRole('main').getByRole('textbox', { name: 'Discount code' }), sheet = page.locator('.admin-sheet')
  await page.getByRole('button', { name: 'Add discount code' }).click()
  await code.fill('EID')
  await tap(page, '/admin/orders?order=11')
  await tap(page, '/admin/orders?order=18')
  await openWaiting(page).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(code).toHaveValue('EID')
  await openWaiting(page).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
  await expect(sheet.getByRole('heading', { name: 'Order #18' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(openWaiting(page)).toHaveCount(0)
})

test('a waiting notification is hidden without access to orders and never reaches another account', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page, { permissions: ['view_orders', 'manage_pages_and_content'] })
  await answerAdmin(page)
  await page.goto('/admin/blog')
  await page.getByRole('button', { name: 'New Post' }).click()
  await tap(page, '/admin/orders?order=18')
  await expect(openWaiting(page)).toBeVisible()
  await changeUser(page, ['manage_pages_and_content'])
  await expect(openWaiting(page)).toHaveCount(0)
  await changeUser(page, ['view_orders', 'manage_pages_and_content'])
  await expect(openWaiting(page)).toBeVisible()
  await changeUser(page, ['view_orders', 'manage_pages_and_content'], 'colleague')
  await expect(page.getByRole('button', { name: 'New Post' })).toBeVisible()
  await expect(openWaiting(page)).toHaveCount(0)
})

test('a filter that staff choose while an order loads keeps the order in the address', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  await answerAdmin(page)
  await page.goto('/admin/orders?view=settlement')
  const main = page.getByRole('main'), sheet = page.locator('.admin-sheet')
  await expect(main.getByRole('heading', { name: 'Pending settlements' })).toBeVisible()
  let held: Route | undefined
  await page.route('**/api/admin/orders/18', route => { if (held) return route.fallback(); held = route })
  await tap(page, '/admin/orders?order=18')
  await openWaiting(page).click()
  await expect.poll(() => !!held).toBe(true)
  await main.getByRole('button', { name: 'All orders' }).click()
  await expect(sheet.getByRole('heading', { name: 'Order #18' })).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/orders\?order=18$/)
  await page.reload()
  await expect(sheet.getByRole('heading', { name: 'Order #18' })).toBeVisible()
})

test('a manual order that staff open while a notification loads stays open', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  await answerAdmin(page)
  await page.route('**/api/admin/orders/draft/options', route => route.fulfill({ json: { ok: true, data: { users: [], products: [], variants: [] } } }))
  await page.goto('/admin/orders')
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  let held: Route | undefined
  await page.route('**/api/admin/orders/18', route => { held = route })
  await tap(page, '/admin/orders?order=18')
  await openWaiting(page).click()
  await expect.poll(() => !!held).toBe(true)
  await page.getByRole('button', { name: 'Manual order' }).click()
  await answerOrders(held!, orders)
  const sheet = page.locator('.admin-sheet')
  await expect(sheet.getByRole('heading', { name: 'Manual order' })).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/orders$/)
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  await expect(sheet).toHaveCount(0)
})
