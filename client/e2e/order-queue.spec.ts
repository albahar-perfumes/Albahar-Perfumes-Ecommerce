import { expect, test, type Page, type Route } from '@playwright/test'
import axe from 'axe-core'
import type { Permission } from '../src/lib/types'
import { answerOrders } from './orders'

const base = { items: [{ id: 1, product_name_en: 'Oud', product_name_ar: 'عود', quantity: 2, unit_price: 6 }], history: [] as object[], total: 12,
  created_at: '2026-01-01 10:00:00', user_name_en: 'Sara', user_name_ar: 'سارة', user_email: 'sara@example.test', payment_method: 'online', payment_status: 'paid' }
const cash = { payment_method: 'cash_on_delivery', settlement_status: 'pending' }
const queue = () => [
  { ...base, id: 11, status: 'confirmed', user_phone: '50000011', contact_phone: '+96550000011' },
  { ...base, id: 12, status: 'delivery_failed', delivery_id: 'D12', delivery_status: 'failed' },
  { ...base, id: 13, status: 'cancelled', queue: 'refund', refundable_fils: 12000, upi_status: 'paid' },
  { ...base, id: 14, status: 'packed', delivery_id: 'D14', delivery_status: 'accepted' },
  { ...base, ...cash, id: 15, status: 'delivered' },
  { ...base, ...cash, id: 16, status: 'delivered' },
  { ...base, id: 17, status: 'placed', payment_status: 'pending', upi_status: 'pending' },
  { ...base, id: 18, status: 'delivered' },
]

async function openOrders(page: Page, orders: ReturnType<typeof queue>, permissions?: Permission[], locale = 'en') {
  await page.addInitScript(([user, lang]) => {
    localStorage.setItem('user', user)
    localStorage.setItem('locale', JSON.stringify(lang))
    localStorage.setItem('cookie-consent:v1', 'rejected')
  }, [JSON.stringify(permissions ? { id: 2, role: 'staff', permissions } : { id: 1, role: 'owner' }), locale])
  await page.route(url => url.pathname.startsWith('/api/'), route => route.fulfill({ json: { ok: true, data: [], total: 0 } }))
  await page.route('**/api/admin/orders?*', route => answerOrders(route, orders))
  await page.route(/\/api\/admin\/orders\/\d+$/, route => answerOrders(route, orders))
  await page.goto('/admin/orders')
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.context().route(url => url.protocol.startsWith('http') && url.origin !== baseURL, route => route.abort())
})

test('staff see each order under its next job, with three separate statuses and one tap to act', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openOrders(page, queue())
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText([
    'To pack 1', 'Delivery failed 1', 'Refunds to complete 1', 'With the courier 1', 'Pending settlements 2', 'Awaiting payment 1'])
  await expect(page.getByRole('button', { name: /^#18/ })).toHaveCount(0)
  const row = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: /^#14/ }) })
  for (const text of ['Fulfilment: Packed', 'Payment: Paid online', 'Delivery: Driver coming to shop']) await expect(row).toContainText(text)

  const sheet = page.getByRole('dialog')
  for (const [action, title] of [['Book courier, order 11', 'Book a courier'], ['Refund, order 13', 'Record refund'], ['Mark received, order 15', /arrive from Armada/]] as const) {
    const button = page.getByRole('button', { name: action })
    await button.press('Enter')
    await expect(sheet.getByRole('heading', { name: title })).toBeFocused()
    await sheet.getByRole('button', { name: 'Close', exact: true }).press('Enter')
    await expect(button).toBeFocused()
  }
  await page.getByRole('button', { name: /^#11/ }).click()
  await sheet.getByRole('button', { name: 'Cancel order' }).click()
  await expect(sheet.getByText('You cannot undo this.')).toBeVisible()
  await page.keyboard.press('Escape') // Escape leaves the form first, then the order.
  await expect(sheet.getByRole('button', { name: 'Cancel order' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
})

test('a search covers finished orders and shows the number that matched', async ({ page }) => {
  const orders = queue()
  Object.assign(orders[7], { contact_phone: '+96550000142' })
  await openOrders(page, orders)
  const search = page.getByRole('searchbox', { name: 'Order number or phone' }), rows = page.getByRole('button', { name: /^#\d/ })
  await search.fill('0142')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('#18')
  await expect(rows.locator('mark')).toHaveText('0142')
  await expect(page.getByText('1 order found')).toBeVisible()
  await search.fill('9999')
  await expect(page.getByText('No orders match "9999". Check what you entered.')).toBeVisible()
  await search.fill('')
  await expect(rows).toHaveCount(7)
})

test('a search that still waits uses the view and filter staff chose meanwhile, and ends when they leave', async ({ page }) => {
  await page.clock.install()
  await openOrders(page, queue())
  const main = page.getByRole('main'), search = main.getByRole('searchbox'), rows = main.getByRole('button', { name: /^#/ })
  await expect(rows).toHaveCount(7)
  const searches: string[] = []
  page.on('request', request => {
    const q = request.headers()['x-order-search']
    if (q) searches.push(`${q} ${new URL(request.url()).search}`)
  })
  await page.clock.pauseAt(Date.now() + 60_000)
  await search.fill('1')
  await page.clock.runFor(200)
  await main.getByRole('button', { name: 'All orders' }).click()
  await main.getByLabel('Fulfilment').selectOption('delivered')
  await expect(rows).toHaveCount(3)
  await page.clock.runFor(299)
  expect(searches).toEqual([])
  await page.clock.runFor(1)
  await expect(page.getByText('3 orders found')).toBeVisible()
  await expect(main.getByRole('button', { name: 'All orders' })).toHaveAttribute('aria-pressed', 'true')
  await expect(main.getByLabel('Fulfilment')).toHaveValue('delivered')
  await search.fill('18')
  await search.press('Enter')
  await expect(rows).toHaveText([/^#18/])
  await search.fill('15')
  await page.getByRole('link', { name: 'Customers', exact: true }).click()
  await expect(main.getByRole('searchbox', { name: 'Name, phone or email' })).toBeVisible()
  await page.clock.runFor(1000)
  expect(searches).toEqual(['1 ?page=1&status=delivered', '18 ?page=1&status=delivered'])
})

test('staff without a permission see who can grant it instead of the action', async ({ page }) => {
  await openOrders(page, queue(), ['view_orders', 'pack_and_book_courier'])
  await expect(page.getByRole('button', { name: 'Book courier, order 11' })).toBeVisible()
  for (const name of ['Refund, order 13', 'Mark received, order 15', 'Record several']) await expect(page.getByRole('button', { name })).toHaveCount(0)
  await page.getByRole('button', { name: /^#13/ }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByText('Ask the owner for the "Record payments and refunds" permission.')).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Refund', exact: true })).toHaveCount(0)
})

test('a refund form opened before a colleague recorded a refund cannot send a second one', async ({ page }) => {
  const orders = queue(), order = orders[2]
  order.history = [{ id: 5, field: 'fulfilment', new_value: 'cancelled', actor: 'staff', created_at: '2026-01-01 11:00:00' }]
  const sent: (string | undefined)[] = []
  await openOrders(page, orders)
  await page.route('**/api/admin/orders/13/refunds', route => {
    const revision = route.request().headers()['if-match']
    sent.push(revision)
    return revision === '"6"' ? route.fulfill({ json: { ok: true, data: null } }) : route.fulfill({ status: 409, json: { ok: false, error: 'STALE_ORDER' } })
  })
  await page.getByRole('button', { name: 'Refund, order 13' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Amount in KWD').fill('4')
  await sheet.getByLabel('Refund method').selectOption('cash')
  await sheet.getByLabel('Refund note').fill('Late delivery')
  order.history.unshift({ id: 6, field: 'payment', new_value: 'refund', actor: 'staff', method: 'cash', amount: 4, note: 'Late delivery', created_at: '2026-01-01 12:00:00' })
  Object.assign(order, { refundable_fils: 8000 })
  await sheet.getByRole('button', { name: 'Send by email' }).click() // Reads the order again.
  await expect(sheet.getByText(/Refundable balance/)).toContainText('8.000')
  await sheet.getByRole('button', { name: 'Record completed refund' }).click()
  await expect(sheet.getByRole('alert')).toContainText('This order changed before you saved. We did not save your changes.')
  await expect(sheet.getByLabel('Amount in KWD')).toHaveCount(0)
  expect(sent).toEqual(['"5"'])
})

test('a late answer for one order leaves the form of the next order open', async ({ page }) => {
  await openOrders(page, queue())
  const held = new Promise<Route>(resolve => page.route('**/api/admin/orders/13/refunds', route => resolve(route)))
  await page.getByRole('button', { name: 'Refund, order 13' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Amount in KWD').fill('4')
  await sheet.getByLabel('Refund method').selectOption('cash')
  await sheet.getByLabel('Refund note').fill('Late delivery')
  await sheet.getByRole('button', { name: 'Record completed refund' }).click()
  const refund = await held
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Book courier, order 11' }).click()
  const branch = sheet.getByRole('radio').first()
  await branch.check()
  await refund.fulfill({ json: { ok: true, data: null } })
  await expect(page.getByText('Refund recorded.')).toHaveCount(1)
  await expect(branch).toBeChecked()
})

test('a rejected uPayments refund closes the form, so the next attempt uses the current order', async ({ page }) => {
  const orders = queue(), order = orders[2]
  order.history = [{ id: 5, field: 'fulfilment', new_value: 'cancelled', actor: 'staff', created_at: '2026-01-01 11:00:00' }]
  const sent: (string | undefined)[] = []
  await openOrders(page, orders)
  await page.route('**/api/payment/refund', route => {
    sent.push(route.request().headers()['if-match'])
    order.history.unshift({ id: 5 + sent.length, field: 'payment', new_value: 'refund_rejected', actor: 'staff', created_at: '2026-01-01 12:00:00' })
    return route.fulfill({ status: 400, json: { ok: false, error: 'Refund failed' } })
  })
  await page.getByRole('button', { name: 'Refund, order 13' }).click()
  const sheet = page.locator('.admin-sheet')
  for (let attempt = 0; attempt < 2; attempt++) {
    await sheet.getByLabel('Refund method').selectOption('gateway')
    await sheet.getByLabel('Amount in KWD').fill('4')
    await sheet.getByLabel('Refund note').fill('Late delivery')
    await sheet.getByRole('button', { name: 'Send through uPayments' }).click()
    await sheet.getByRole('button', { name: 'Confirm' }).click()
    await expect(sheet.getByRole('alert')).toHaveText('Refund unconfirmed. Check uPayments before trying again.')
    await expect(sheet.getByLabel('Amount in KWD')).toHaveCount(0)
    await sheet.getByRole('button', { name: 'Refund', exact: true }).click()
  }
  expect(sent).toEqual(['"5"', '"6"'])
})

test('a confirmation for one courier booking cannot release the next one', async ({ page }) => {
  const orders = queue(), order = Object.assign(orders[0], { delivery_id: 'reserving', delivery_status: 'booking_unknown', booking_reference: 'ALB-11-1' })
  let releases = 0
  await openOrders(page, orders)
  await page.route('**/api/delivery/confirm-absent', route => { releases++; return route.fulfill({ json: { ok: true, data: null } }) })
  const email = new Promise<Route>(resolve => page.route('**/api/admin/orders/11/invoice-email', route => resolve(route)))
  await page.getByRole('button', { name: /^#11/ }).click()
  const sheet = page.locator('.admin-sheet')
  await sheet.getByRole('button', { name: 'Send by email' }).click() // Its answer reads the order again.
  await sheet.getByText('Armada confirmed there is no booking').click()
  await sheet.getByLabel('How did Armada confirm this?').fill('Support case 123')
  await sheet.getByRole('button', { name: 'Release booking hold' }).click()
  await expect(sheet.getByText(/no driver was booked for ALB-11-1/)).toBeVisible()
  // A colleague released that booking and tried another one.
  order.booking_reference = 'ALB-11-2'
  await (await email).fulfill({ json: { ok: true, data: null } })
  await expect(sheet.getByText('Booking reference: ALB-11-2')).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Confirm' })).toHaveCount(0)
  await sheet.getByText('Armada confirmed there is no booking').click()
  await expect(sheet.getByLabel('How did Armada confirm this?')).toHaveValue('')
  await expect(sheet.getByRole('button', { name: 'Release booking hold' })).toBeDisabled()
  expect(releases).toBe(0)
})

test('the settlement form keeps the payment revision staff opened even when the order refreshes', async ({ page }) => {
  const payment = { id: 5, field: 'payment', new_value: 'paid', actor: 'armada', created_at: base.created_at }
  const order = { ...queue()[4], history: [payment] }
  await openOrders(page, [order], ['view_orders', 'mark_settlements_received'])
  const revisions: string[] = []
  await page.route('**/api/admin/orders/settlements', route => {
    revisions.push(route.request().headers()['if-match'])
    return route.fulfill({ status: 412, json: { ok: false, error: 'STALE_ORDER' } })
  })
  await page.getByRole('button', { name: /^#15/ }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Mark settlement received' }).click()
  await sheet.getByLabel('Received date').fill('2026-01-02')
  // Sending the invoice reads the order again after a colleague corrects the payment.
  order.payment_status = 'pending'
  order.history.unshift({ ...payment, id: 6, actor: 'staff', new_value: 'pending' })
  await sheet.getByRole('button', { name: 'Send by email' }).click()
  await expect(sheet.getByText('Cash pending', { exact: true })).toBeVisible()
  await sheet.getByRole('button', { name: 'Mark received' }).click()
  await expect(sheet.getByLabel('Received date')).toBeHidden()
  await expect(sheet.getByRole('alert')).toContainText('This order changed before you saved.')
  expect(revisions).toEqual(['"15:5"'])
})

test('one transfer can cover orders that also need a refund, and stays as sent while it saves', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const orders = queue().slice(4, 6).map(o => ({ ...o, queue: 'refund', refundable_fils: 12000 }))
  orders[1].history = [{ id: 8, field: 'invoice', new_value: 'email', actor: 'staff', created_at: base.created_at },
    { id: 7, field: 'payment', new_value: 'paid', actor: 'armada', created_at: base.created_at }]
  await openOrders(page, orders as ReturnType<typeof queue>)
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(['Refunds to complete 2', 'Pending settlements'])
  const held = new Promise<Route>(resolve => page.route('**/api/admin/orders/settlements', route => resolve(route)))
  await page.getByRole('button', { name: 'Record several' }).click()
  const sheet = page.locator('.admin-sheet'), date = sheet.getByLabel('Received date')
  await sheet.getByRole('button', { name: 'Select all on this page' }).click()
  await date.fill('2026-01-02')
  await date.press('Enter')
  const request = await held
  expect(request.request().postDataJSON()).toEqual({ order_ids: [15, 16], received_on: '2026-01-02' })
  expect(request.request().headers()['if-match']).toBe('"15:0,16:7"')
  await expect(sheet.getByRole('button', { name: 'Clear selection' })).toBeDisabled()
  await expect(sheet.getByRole('checkbox', { name: /15/ })).toBeDisabled()
  await expect(date).toBeFocused()
  await date.fill('2026-01-03')
  await expect(date).toHaveValue('2026-01-02')
  await request.fulfill({ json: { ok: true, data: null } })
  await expect(page.getByText('Settlement recorded.')).toBeVisible()
})

test('open orders and settlements close when staff lose the permission', async ({ page }) => {
  const signIn = (permissions: Permission[]) => page.evaluate(user => { // The same account signs in again from another tab.
    localStorage.setItem('user', user)
    window.dispatchEvent(new StorageEvent('storage', { key: 'user', newValue: user }))
  }, JSON.stringify({ id: 2, role: 'staff', permissions }))
  await openOrders(page, queue(), ['view_orders', 'mark_settlements_received'])
  const sheet = page.locator('.admin-sheet')
  await page.getByRole('button', { name: 'Record several' }).click()
  await expect(sheet.getByRole('checkbox')).toHaveCount(2)
  await signIn(['view_orders', 'create_manual_orders'])
  await expect(sheet).toHaveCount(0)
  await page.getByRole('button', { name: /^#15/ }).click()
  await expect(sheet).toBeVisible()
  await signIn(['create_manual_orders'])
  await expect(sheet).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Manual order' })).toBeVisible()
  // Nothing opens by itself when the permission returns.
  await signIn(['view_orders', 'mark_settlements_received', 'create_manual_orders'])
  await expect(page.getByRole('button', { name: /^#15/ })).toBeVisible()
  await expect(sheet).toHaveCount(0)
})

test('packing and cancelling send the order staff saw, and close when a colleague changed it', async ({ page }) => {
  const orders = queue(), order = orders[0]
  order.history = [{ id: 5, field: 'fulfilment', new_value: 'confirmed', actor: 'system', created_at: '2026-01-01 11:00:00' }]
  const sent: (string | undefined)[] = []
  const answers = [{ status: 502, json: { ok: false, error: 'Armada is busy' } }, { status: 412, json: { ok: false, error: 'STALE_ORDER' } }, { status: 412, json: { ok: false, error: 'STALE_ORDER' } }]
  await openOrders(page, orders)
  const refuse = (route: Route) => { sent.push(route.request().headers()['if-match']); return route.fulfill(answers[sent.length - 1]) }
  await page.route('**/api/delivery/dispatch', refuse)
  await page.route('**/api/admin/orders/11/status', refuse)
  await page.getByRole('button', { name: 'Book courier, order 11' }).click()
  const sheet = page.locator('.admin-sheet'), branch = sheet.getByRole('radio').first()
  await branch.check()
  await sheet.getByRole('button', { name: 'Book courier', exact: true }).click()
  await expect(sheet.getByRole('alert')).toHaveText('Armada is busy')
  await expect(branch).toBeChecked()
  // A colleague's booking failed, and the order is ready to pack again.
  Object.assign(order, { delivery_retry_attempt: 2 })
  order.history.unshift({ id: 8, field: 'fulfilment', new_value: 'confirmed', actor: 'staff', created_at: '2026-01-01 12:00:00' })
  await sheet.getByRole('button', { name: 'Book courier', exact: true }).click()
  await expect(sheet.getByRole('alert')).toContainText('This order changed before you saved.')
  await expect(sheet.getByRole('radio')).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Cancel order' }).click()
  await sheet.getByRole('button', { name: 'Cancel order' }).click()
  await expect(sheet.getByRole('alert')).toContainText('This order changed before you saved.')
  await expect(sheet.getByText('You cannot undo this.')).toHaveCount(0)
  // Staff saw Armada refuse the first attempt, so choosing the branch again is about the second one.
  expect(sent).toEqual(['"0-5"', '"1-5"', '"2-8"'])
})

test('an open cancellation never covers a payment and courier that arrive later', async ({ page }) => {
  const orders = queue(), order = Object.assign(orders[0], { payment_status: 'pending' })
  order.history = [{ id: 5, field: 'fulfilment', new_value: 'confirmed', actor: 'staff', created_at: '2026-01-01 11:00:00' }]
  await openOrders(page, orders)
  let email: Route | undefined, sent: string | undefined
  await page.route('**/api/admin/orders/11/invoice-email', route => { email = route })
  await page.route('**/api/admin/orders/11/status', route => {
    sent = route.request().headers()['if-match']
    return route.fulfill({ status: 412, json: { ok: false, error: 'STALE_ORDER' } })
  })
  await page.getByRole('button', { name: /^#11/ }).click()
  const sheet = page.locator('.admin-sheet')
  await sheet.getByRole('button', { name: 'Send by email' }).click() // Its answer reads the order again.
  await expect.poll(() => !!email).toBe(true)
  await sheet.getByRole('button', { name: 'Cancel order' }).click()
  Object.assign(order, { payment_status: 'paid', status: 'packed', delivery_id: 'D9', delivery_status: 'pending', delivery_retry_attempt: 1 })
  order.history.unshift({ id: 9, field: 'fulfilment', new_value: 'packed', actor: 'staff', created_at: '2026-01-01 12:00:00' })
  await email!.fulfill({ json: { ok: true, data: null } })
  await expect(sheet.getByText('The Armada booking is cancelled.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Cancel order' }).click()
  await expect(sheet.getByRole('alert')).toContainText('This order changed before you saved.')
  expect(sent).toBe('"0-5"')
})

test('a booking result names the branch only while that booking is the current one', async ({ page }) => {
  const orders = queue(), order = orders[0]
  await openOrders(page, orders)
  let answer: Route | undefined
  await page.route('**/api/delivery/dispatch', route => { answer = route })
  const sheet = page.locator('.admin-sheet'), booked = sheet.getByText('Courier booked for order 11 from Fahad Al Ahmad.')
  const book = async () => {
    answer = undefined
    await page.getByRole('button', { name: 'Book courier, order 11' }).click()
    await sheet.getByRole('radio', { name: 'Fahad Al Ahmad' }).check()
    await sheet.getByRole('button', { name: 'Book courier', exact: true }).click()
    await expect.poll(() => !!answer).toBe(true)
  }
  const become = (code: string, branch: string) => Object.assign(order, { status: 'packed', delivery_id: code, delivery_status: 'pending', delivery_branch: branch })
  await book()
  // This booking failed, and a colleague booked another courier, before its answer arrived.
  become('D2', 'qurain')
  await answer!.fulfill({ json: { ok: true, data: { code: 'D1' } } })
  await expect(sheet.getByText('D2', { exact: true })).toBeVisible()
  await expect(booked).toHaveCount(0)
  await page.keyboard.press('Escape')
  Object.assign(order, { status: 'confirmed', delivery_id: undefined, delivery_status: undefined, delivery_branch: undefined })
  await page.getByRole('button', { name: 'Refresh orders' }).click()
  await book()
  become('D3', 'fahad')
  await answer!.fulfill({ json: { ok: true, data: { code: 'D3' } } })
  await expect(sheet.getByText('D3', { exact: true })).toBeVisible()
  await expect(booked).toBeVisible()
})

test('a refusal question and a WhatsApp link close when the delivery or the phone number changes', async ({ page }) => {
  const orders = queue(), order = Object.assign(orders[1], { user_phone: '50000012', contact_phone: '+96550000012' })
  order.history = [{ id: 5, field: 'fulfilment', new_value: 'delivery_failed', actor: 'armada', created_at: '2026-01-01 11:00:00' }]
  await openOrders(page, orders)
  await page.evaluate(() => { Object.defineProperty(window, 'open', { value: () => null }) })
  await page.route('**/api/admin/orders/12/invoice-whatsapp', route => route.fulfill({ json: { ok: true, data: { url: 'https://store.example.test/private', phone: '96550000012', subject: 'Invoice' } } }))
  let email: Route | undefined
  await page.route('**/api/admin/orders/12/invoice-email', route => { email = route })
  await page.getByRole('button', { name: /^#12/ }).click()
  const sheet = page.locator('.admin-sheet'), chat = sheet.getByRole('link', { name: 'Open WhatsApp' })
  await sheet.getByRole('button', { name: 'Send on WhatsApp' }).click()
  await expect(chat).toHaveAttribute('href', /96550000012/)
  await expect(sheet.locator('[aria-busy=true]')).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Send by email' }).click() // Its answer reads the order again.
  await expect.poll(() => !!email).toBe(true)
  await sheet.getByRole('button', { name: 'Mark as refused' }).click()
  await expect(sheet.getByRole('button', { name: 'Confirm', exact: true })).toBeVisible()
  order.history.unshift({ id: 9, field: 'fulfilment', new_value: 'delivery_failed', actor: 'armada', created_at: '2026-01-01 12:00:00' })
  Object.assign(order, { user_phone: '50000099', contact_phone: '+96550000099' })
  await email!.fulfill({ json: { ok: true, data: null } })
  await expect(sheet.getByText('+96550000099')).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Confirm', exact: true })).toHaveCount(0)
  await expect(chat).toHaveCount(0)
})

for (const locale of ['ar', 'en']) test(`orders fit phones, large text and computers in ${locale}`, async ({ page, browserName }) => {
  test.slow()
  await openOrders(page, queue(), undefined, locale)
  const check = async (name: string) => {
    await page.evaluate(() => document.fonts.ready)
    const problems = await page.evaluate(() => {
      const top = document.querySelector('dialog[open]') ?? document.querySelector('main')!
      const small = [...top.querySelectorAll<HTMLElement>('button, a[href], select, input:not([type=radio], [type=checkbox])')].filter(el => {
        const { width, height } = el.getBoundingClientRect()
        return width && (width < 43.9 || height < 43.9)
      }).map(el => `small: ${el.textContent || el.getAttribute('aria-label')}`)
      const wide = [document.documentElement, ...document.querySelectorAll('dialog[open], dialog[open] > div')].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => `wide: ${el.tagName}`)
      return [...small, ...wide]
    })
    expect.soft(problems, name).toEqual([])
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${locale}-${browserName}.png` })
  }
  const order = page.getByRole('button', { name: /^#13/ }), close = page.getByRole('dialog').getByRole('button', { name: locale === 'ar' ? 'إغلاق' : 'Close', exact: true })
  for (const [name, width, height, size] of [['phone', 390, 844, '100%'], ['large', 390, 844, '200%'], ['computer', 1440, 900, '100%']] as const) {
    await page.setViewportSize({ width, height })
    await page.evaluate(value => document.documentElement.style.setProperty('font-size', value, 'important'), size)
    await expect(order).toBeVisible()
    await page.evaluate(() => scrollTo(0, 0))
    await check(`${name}-list`)
    await order.click()
    await expect(close).toBeVisible()
    await check(`${name}-order`)
    if (name === 'phone') {
      await page.addScriptTag({ content: axe.source })
      expect.soft(await page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] })).violations
        .flatMap(rule => rule.nodes.map(node => `${rule.id}: ${node.target}`)))).toEqual([])
    }
    await page.locator('[data-step=refund]').click()
    await check(`${name}-form`)
    await close.click()
  }
})

test('Today opens every order whose cash Armada holds, including one that waits for a refund', async ({ page }) => {
  const orders = [...queue(),
    { ...base, ...cash, id: 19, status: 'returned', queue: 'refund', refundable_fils: 12000 },
    { ...base, ...cash, id: 20, status: 'returned', payment_status: 'pending' },
    { ...base, ...cash, id: 21, status: 'delivered', settlement_status: 'received' }]
  await openOrders(page, orders)
  await page.route('**/api/admin/stats', route => route.fulfill({ json: { ok: true, data: {
    online: { orders: 0, total: 0 }, cash: { orders: 0, total: 0 }, international: { orders: 0, total: 0 }, settlements: { orders: 3, total: 36 }, lowSizes: 0 } } }))
  await page.getByRole('link', { name: 'Today', exact: true }).click()
  const main = page.getByRole('main'), rows = main.getByRole('button', { name: /^#/ }), title = main.getByRole('heading', { name: 'Pending settlements', exact: true })
  const listed = async () => {
    await expect(title).toBeVisible()
    await expect(rows).toHaveText([/^#15/, /^#16/, /^#19/])
  }
  await main.getByRole('link', { name: /Pending settlements.*3 orders/ }).click()
  await listed()
  await page.reload()
  await listed()
  await main.getByRole('button', { name: 'Record several' }).click()
  await expect(page.locator('.admin-sheet').getByRole('checkbox')).toHaveCount(3)
  await page.keyboard.press('Escape')

  await main.getByRole('link', { name: 'Clear this filter' }).press('Enter')
  await expect(main.getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  await expect(main.getByRole('heading', { name: 'Orders', exact: true })).toBeFocused()
  await expect(page).toHaveURL(/\/admin\/orders$/)
  await page.goBack()
  await listed()
  const all = main.getByRole('button', { name: 'All orders' })
  await all.press('Enter')
  await expect(rows).toHaveCount(orders.length)
  await expect(title).toHaveCount(0)
  await expect(page).toHaveURL(/\/admin\/orders$/)
  await expect(all).toBeFocused()
})

test('a customer link finds a finished order, and a new search replaces it', async ({ page }) => {
  await openOrders(page, queue(), ['view_orders'])
  await page.route('**/api/admin/customers/4', route => route.fulfill({ json: { ok: true, data: {
    id: 4, email: 'sara@example.test', name_en: 'Sara', name_ar: 'سارة', phone: null, is_wholesale: 0, order_count: 1,
    orders: [{ id: 18, created_at: '2026-01-01 10:00:00', status: 'delivered', payment_method: 'online', payment_status: 'paid', total: 12 }] } } }))
  await page.goto('/admin/customers/4')
  const main = page.getByRole('main'), rows = main.getByRole('button', { name: /^#/ }), search = main.getByRole('searchbox')
  const link = main.getByRole('link', { name: /^18/ })
  await link.click()
  await expect(rows).toHaveText([/^#18/])
  await expect(main.getByRole('heading', { name: 'Orders matching "18"' })).toBeVisible()
  await expect(search).toHaveValue('18')

  await search.fill('50000011')
  await expect(rows).toHaveText([/^#11/])
  await expect(search).toBeFocused()
  // Phone numbers must not stay in the browser history.
  await expect(page).toHaveURL(/\/admin\/orders$/)
  await expect(main.getByRole('link', { name: 'Clear this filter' })).toHaveCount(0)

  await page.goBack()
  await link.click()
  await expect(rows).toHaveText([/^#18/])
  await page.locator('aside').getByRole('link', { name: 'Orders', exact: true }).click()
  await expect(main.getByRole('heading', { name: 'To pack 1' })).toBeVisible()
  await expect(search).toHaveValue('')
  // The browser's Back and Forward buttons must show the list that belongs to each address.
  await main.getByRole('button', { name: 'All orders' }).click()
  await expect(rows).toHaveCount(queue().length)
  await page.goBack()
  await expect(rows).toHaveText([/^#18/])
  await page.goForward()
  await expect(main.getByRole('heading', { name: 'To pack 1' })).toBeVisible()
})

for (const locale of ['ar', 'en']) for (const width of [390, 320]) test(`the page tabs never cover order controls at ${width} px in ${locale}`, async ({ page, browserName }) => {
  test.slow()
  await page.setViewportSize({ width, height: 700 })
  await openOrders(page, queue(), undefined, locale)
  const sheet = page.locator('.admin-sheet'), rows = page.getByRole('main').getByRole('button', { name: /^#/ })
  const check = async (scope: string, name: string) => {
    await page.evaluate(() => document.fonts.ready)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tabs-${name}-${width}-${locale}-${browserName}.png` })
    // Bring each control into view as keyboard focus does, then look for anything on top of it.
    const covered = await page.evaluate(scope => [...document.querySelectorAll<HTMLElement>(`${scope} :is(button, a[href], input, select, summary, textarea)`)].filter(el => {
      if (!el.checkVisibility() || el.matches(':disabled')) return false
      el.scrollIntoView({ block: 'nearest', behavior: 'instant' })
      const { left, top, width, height } = el.getBoundingClientRect()
      return [3, height / 2, height - 3].some(y => {
        const hit = document.elementFromPoint(left + width / 2, top + y)
        return !hit || !(el.contains(hit) || hit.contains(el))
      })
    }).map(el => el.textContent || el.getAttribute('aria-label') || el.outerHTML), scope)
    expect.soft(covered, name).toEqual([])
  }
  await expect(rows).toHaveCount(7)
  await expect(page.locator('.admin-tabs')).toBeInViewport({ ratio: 1 })
  await check('main', 'list')
  await page.getByRole('button', { name: /^#11/ }).click()
  await expect(sheet).toBeVisible()
  await check('.admin-sheet', 'order')
  await sheet.locator('[data-step=pack]').click()
  await check('.admin-sheet', 'booking')
  await sheet.getByRole('button', { name: locale === 'ar' ? 'إغلاق' : 'Close', exact: true }).click()

  await page.goto('/admin/orders?view=settlement')
  await expect(rows).toHaveCount(2)
  await check('main', 'settlement-list')
  await page.getByRole('button', { name: locale === 'ar' ? 'تسجيل عدة تسويات' : 'Record several' }).click()
  await sheet.getByRole('checkbox').first().check()
  await check('.admin-sheet', 'settlement')
})

const manualOrder = {
  en: { open: 'Manual order', customer: 'Select a customer', product: 'Product 1', notes: 'Notes (optional)', create: 'Create Order', logout: 'Logout', cancel: 'Cancel', confirm: 'Confirm',
    leave: 'Leave this page? You will lose your unsaved changes.', leaving: 'Log out? You will lose your unsaved changes.' },
  ar: { open: 'طلب يدوي', customer: 'اختر عميلاً', product: 'المنتج 1', notes: 'ملاحظات (اختياري)', create: 'إنشاء طلب', logout: 'تسجيل الخروج', cancel: 'إلغاء', confirm: 'تأكيد',
    leave: 'هل تريد مغادرة الصفحة؟ ستفقد التغييرات غير المحفوظة.', leaving: 'هل تريد تسجيل الخروج؟ ستفقد التغييرات غير المحفوظة.' },
}
async function openManualOrders(page: Page, locale: 'en' | 'ar') {
  await openOrders(page, queue(), undefined, locale)
  await page.route('**/api/admin/orders/draft/options', route => route.fulfill({ json: { ok: true, data: {
    users: [{ id: 2, email: 'buyer@example.test', name_en: 'Buyer', name_ar: 'مشترٍ', is_wholesale: 0 }], products: [{ id: 3, name_en: 'Oud', name_ar: 'عود', price: 10 }], variants: [] } } }))
  await page.route('**/api/admin/orders/draft/addresses/2', route => route.fulfill({ json: { ok: true, data: [{ id: 7, street: 'Sample Street', city: 'Kuwait' }] } }))
  const t = manualOrder[locale], sheet = page.locator('dialog.admin-sheet')
  return { t, sheet, open: page.getByRole('button', { name: t.open }), question: page.getByRole('dialog', { name: t.leave }), reviews: page.locator('.admin-side a[href="/admin/reviews"]'),
    product: sheet.getByRole('combobox', { name: t.product }), notes: sheet.getByRole('textbox', { name: t.notes }) }
}

test('a lost manual order response can be retried after closing the tab', async ({ page, context }) => {
  const attempts: string[] = []
  async function submit(tab: Page) {
    const { t, sheet, open, product } = await openManualOrders(tab, 'en')
    await tab.route('**/api/admin/orders/draft', route => {
      attempts.push(route.request().postDataJSON().attempt)
      if (attempts.length === 1) return route.abort()
      return route.fulfill({ json: { ok: true, data: { id: 88, already_created: attempts.length === 2 } } })
    })
    await open.click()
    await sheet.getByLabel(t.customer).selectOption('2')
    await product.selectOption('3')
    await sheet.getByRole('button', { name: t.create }).click()
  }
  await submit(page)
  await expect(page.getByRole('alert')).toContainText('may already be saved')
  await page.close()
  const retry = await context.newPage()
  await submit(retry)
  await expect(retry.getByRole('status').filter({ hasText: 'Order #88 was already saved' })).toBeVisible()
  expect(attempts[1]).toBe(attempts[0])
  const repeat = await context.newPage()
  await submit(repeat)
  await expect(repeat.getByRole('status').filter({ hasText: 'Order #88 created' })).toBeVisible()
  expect(attempts[2]).not.toBe(attempts[0])
})

test('removing a blank manual order line keeps the next product and its quantity', async ({ page }) => {
  const { t, sheet, open, product, notes } = await openManualOrders(page, 'en')
  await page.route('**/api/admin/orders/draft', route => route.fulfill({ status: 201, json: { ok: true, data: { id: 88 } } }))
  await open.click()
  await sheet.getByRole('combobox', { name: t.customer }).selectOption('2')
  await notes.fill('Gift')
  const add = sheet.getByRole('button', { name: /Add item/ })
  await add.click()
  await sheet.getByRole('combobox', { name: 'Product 2' }).selectOption('3')
  await sheet.getByLabel('Quantity 2').fill('2')
  await sheet.getByRole('button', { name: t.create }).click()
  await expect(sheet.getByRole('alert')).toHaveText('Fill all products and quantities')
  await sheet.getByRole('button', { name: 'Remove Product 1' }).press('Enter')
  await expect(add).toBeFocused()
  await expect(sheet.getByRole('alert')).toHaveCount(0)
  await expect(sheet.getByRole('button', { name: /Remove/ })).toHaveCount(0)
  await expect(product).toHaveValue('3')
  await expect(sheet.getByLabel('Quantity 1')).toHaveValue('2')
  await expect(sheet.getByText('Subtotal: 20.000 KWD')).toBeVisible()
  const order = page.waitForRequest('**/api/admin/orders/draft')
  await sheet.getByRole('button', { name: t.create }).click()
  expect((await order).postDataJSON()).toMatchObject({ user_id: 2, notes: 'Gift', expected_subtotal: 20,
    items: [{ product_id: 3, quantity: 2 }], expected_prices: [{ price: 10, list_price: null }] })
})

for (const locale of ['en', 'ar'] as const) test(`leaving Orders asks while a closed manual order keeps products or notes in ${locale}`, async ({ page }) => {
  const { t, sheet, open, question, reviews, product, notes } = await openManualOrders(page, locale)
  const cancel = question.getByRole('button', { name: t.cancel })
  await page.goto('/admin/orders?q=18')
  await open.click()
  await notes.fill('Gift')
  await notes.fill('')
  await sheet.press('Escape')
  await expect(sheet).toHaveCount(0)
  // A manual order without entries is not a change.
  await reviews.click()
  await expect(page).toHaveURL(/reviews$/)

  await page.goBack()
  await open.click()
  await product.selectOption('3')
  await notes.fill('Gift')
  await sheet.press('Escape')
  await expect(sheet).toHaveCount(0)
  await reviews.click()
  await cancel.click()
  await expect(question).toHaveCount(0)
  await page.getByRole('button', { name: t.logout }).click()
  const logout = page.getByRole('dialog', { name: t.leaving })
  await logout.getByRole('button', { name: t.cancel }).click()
  const closing = page.waitForEvent('dialog')
  await page.close({ runBeforeUnload: true })
  const browserQuestion = await closing
  expect(browserQuestion.type()).toBe('beforeunload')
  await browserQuestion.dismiss()

  // A link to another list starts this screen again, and the products and notes stay.
  await expect(page.getByRole('main').getByRole('searchbox')).toHaveValue('18')
  await page.getByRole('main').locator('a[href="/admin/orders"]').click()
  await expect(page.getByRole('main').getByRole('searchbox')).toHaveValue('')
  await open.click()
  await expect(product).toHaveValue('3')
  await expect(notes).toHaveValue('Gift')
  await sheet.press('Escape')
  await reviews.click()
  await question.getByRole('button', { name: t.confirm }).click()
  await expect(page).toHaveURL(/reviews$/)
})

test('a manual order that saves while staff return to another list no longer asks', async ({ page }) => {
  const { t, sheet, open, question, reviews, product, notes } = await openManualOrders(page, 'en')
  const saved = Promise.withResolvers<void>()
  await page.route('**/api/admin/orders/draft', async route => {
    await saved.promise
    await route.fulfill({ status: 201, json: { ok: true, data: { id: 88 } } })
  })
  await page.goto('/admin/orders?q=18')
  const search = page.getByRole('main').getByRole('searchbox', { includeHidden: true })
  await page.getByRole('main').locator('a[href="/admin/orders"]').click()
  await expect(search).toHaveValue('')
  await open.click()
  await sheet.getByRole('combobox', { name: t.customer }).selectOption('2')
  await product.selectOption('3')
  await notes.fill('Gift')
  await sheet.getByRole('button', { name: t.create }).click()
  await page.goBack()
  await expect(search).toHaveValue('18')
  saved.resolve()
  await expect(page.getByRole('status').filter({ hasText: 'Order #88 created.' })).toBeVisible()
  await expect(sheet).toHaveCount(0)
  await reviews.click()
  await expect(page).toHaveURL(/reviews$/)
  await expect(question).toHaveCount(0)
})

for (const locale of ['en', 'ar'] as const) test(`the question about a second order waits for the one about leaving in ${locale}`, async ({ page }) => {
  const { t, sheet, open, question, product, notes } = await openManualOrders(page, locale)
  const attempts: string[] = []
  let answer = Promise.withResolvers<void>()
  await page.route('**/api/admin/orders/draft', async route => {
    attempts.push(route.request().postDataJSON().attempt)
    // The server saves the first order, but its answer is lost.
    if (attempts.length === 1) return route.abort()
    await answer.promise
    await route.fulfill({ status: 409, json: { ok: false, error: 'ORDER_ALREADY_CREATED', data: { id: 88 } } })
  })
  await page.goto('/admin/reviews')
  await page.locator('.admin-side a[href="/admin/orders"]').click()
  await open.click()
  await sheet.getByRole('combobox', { name: t.customer }).selectOption('2')
  await product.selectOption('3')
  const create = sheet.getByRole('button', { name: t.create, includeHidden: true })
  await create.click()
  await expect(sheet.getByRole('alert')).toBeVisible()
  await notes.fill('Gift')
  const second = page.getByRole('dialog', { name: '88' })

  async function answerWhileLeaving() {
    answer = Promise.withResolvers<void>()
    await create.click()
    await expect(create).toBeDisabled()
    await page.goBack()
    await expect(question).toBeVisible()
    answer.resolve()
    await expect(create).toBeEnabled()
    await expect(page.locator('dialog[data-question]')).toHaveCount(1)
  }
  await answerWhileLeaving()
  await question.getByRole('button', { name: t.cancel }).click()
  await expect(second.getByRole('button', { name: t.cancel })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(second).toHaveCount(0)
  await expect(create).toBeFocused()
  await expect(notes).toHaveValue('Gift')

  await answerWhileLeaving()
  await question.getByRole('button', { name: t.confirm }).click()
  await expect(page).toHaveURL(/reviews$/)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(attempts).toEqual([attempts[0], attempts[0], attempts[0]])
})

test('Back asks inside an open manual order, and a saved one no longer asks', async ({ page }) => {
  const { t, sheet, open, question, reviews, product, notes } = await openManualOrders(page, 'en')
  await page.route('**/api/admin/orders/draft', route => route.fulfill({ status: 201, json: { ok: true, data: { id: 88 } } }))
  await page.goto('/admin/reviews')
  await page.locator('.admin-side a[href="/admin/orders"]').click()
  await open.click()
  await sheet.getByRole('combobox', { name: t.customer }).selectOption('2')
  await product.selectOption('3')
  await notes.fill('Gift')
  await page.goBack()
  await expect(question.getByRole('button', { name: t.cancel })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(question).toHaveCount(0)
  await expect(sheet).toBeVisible()
  await expect(notes).toBeFocused()
  await expect(notes).toHaveValue('Gift')
  await sheet.getByRole('button', { name: t.create }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Order #88 created.' })).toBeVisible()
  await reviews.click()
  await expect(page).toHaveURL(/reviews$/)
})
