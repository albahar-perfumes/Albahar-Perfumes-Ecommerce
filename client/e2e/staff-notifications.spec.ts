import { expect, test, type Page, type Route } from '@playwright/test'
import type { Permission } from '../src/lib/types'
import { answerOrders } from './orders'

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
  const sheet = page.locator('.admin-sheet')
  await sheet.locator('[data-step=refund]').click()
  await sheet.getByLabel('Amount in KWD').fill('3')
  await sheet.getByLabel('Refund method').selectOption('gateway')
  await sheet.getByLabel('Refund note').fill('Late delivery')
  await sheet.getByRole('button', { name: 'Send through uPayments' }).click()
  await sheet.getByRole('button', { name: 'Confirm' }).click()
  return { sheet, refund: await request, count: () => sent }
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
  const sheet = page.locator('.admin-sheet')
  await expect(sheet.getByRole('heading', { name: 'Order #18' })).toBeFocused()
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

  // With no sheet open, the order opens at once.
  await page.keyboard.press('Escape')
  await tap(page, '/admin/orders?order=11')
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

test('a wallet alert waits on Orders until staff open it', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  await answerAdmin(page)
  await page.goto('/admin/orders')
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  await tap(page, '/admin?alert=wallet')
  await openWaiting(page).click()
  await expect(page.getByText("Today's sales")).toBeVisible()
})

test('a message about a missing order does not stay beside another order', async ({ page }) => {
  await fakeBrowser(page)
  await signIn(page)
  await answerAdmin(page)
  await page.goto('/admin')
  await expect(page.getByText("Today's sales")).toBeVisible()
  await tap(page, '/admin/orders?order=11')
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
  await page.evaluate(user => {
    localStorage.setItem('user', user)
    window.dispatchEvent(new StorageEvent('storage', { key: 'user', newValue: user }))
  }, JSON.stringify({ id: 2, role: 'staff', permissions: ['create_manual_orders', 'view_orders'] }))
  await expect(page.getByRole('main').getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  await expect(page.locator('.admin-sheet')).toHaveCount(0)
  await tap(page, '/admin/orders?order=18')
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
  // A suspended page receives its messages only when it runs again.
  await page.addInitScript(() => {
    const held: MessageEvent[] = []
    let suspended = false
    navigator.serviceWorker.addEventListener('message', event => {
      if (!suspended) return
      event.stopImmediatePropagation()
      held.push(event)
    })
    Object.assign(window, { suspend: (value: boolean) => {
      suspended = value
      for (const { data, ports } of held.splice(0)) navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data, ports: [...ports] }))
    } })
  })
  const suspend = (value: boolean) => page.evaluate(value => (window as unknown as { suspend: (value: boolean) => void }).suspend(value), value)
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
  const push = async (data: object) => { await deliver('push', data); return shown() }

  expect(await push({ title: 'تم تأكيد الطلب', body: 'الطلب رقم 11', locale: 'ar', tag: 'alert-1', url: '/admin/orders?order=11' })).toEqual([
    { title: 'تم تأكيد الطلب', body: 'الطلب رقم 11', lang: 'ar', dir: 'rtl', tag: 'alert-1', icon: '/admin-app/icon-192.png', data: { url: '/admin/orders?order=11' } }])
  const [, wallet] = await push({ title: 'Low Armada wallet balance', body: 'Top up the wallet.', locale: 'en', tag: 'alert-2', url: 'https://example.test/admin' })
  expect(wallet).toMatchObject({ title: 'Low Armada wallet balance', lang: 'en', dir: 'ltr', data: { url: '/admin' } })

  // Tapping the notification hands its address to the open admin, which opens the order.
  await deliver('notificationclick', { url: '/admin/orders?order=11' })
  await expect(page.locator('.admin-sheet').getByRole('heading', { name: 'Order #11' })).toBeVisible()
  expect(await page.evaluate(() => caches.keys())).toEqual([])

  // A suspended admin answers late. A new window could replace it and lose what staff entered.
  await page.keyboard.press('Escape')
  await suspend(true)
  await deliver('notificationclick', { url: '/admin/orders?order=18' })
  await expect.poll(async () => (await shown()).slice(2)).toEqual(['focused', 'focused'])
  await suspend(false)
  await expect(page.locator('.admin-sheet').getByRole('heading', { name: 'Order #18' })).toBeVisible()

  // The offline page cannot open an order, so it only comes to the front.
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'No internet connection' })).toBeVisible()
  await deliver('notificationclick', { url: '/admin/orders?order=18' })
  await expect.poll(async () => (await shown()).slice(2)).toEqual(['focused', 'focused', 'focused'])

  // A new window opens only when no admin is open.
  await page.goto('about:blank')
  await deliver('notificationclick', { url: '/admin/orders?order=18' })
  await expect.poll(async () => (await shown()).at(-1)).toEqual({ opened: '/admin/orders?order=18' })
})
