import { after, before, beforeEach, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createDecipheriv, createECDH, hkdfSync, randomBytes, type ECDH } from 'node:crypto'
import { EventEmitter } from 'node:events'
import https from 'node:https'
import { generateVAPIDKeys } from 'web-push'
import { getDb } from '../../db/index.js'
import { isPushEndpoint, startPush } from '../../lib/push.js'
import { changeOrder, releaseBooking, startOrder } from '../../lib/orderState.js'
import { createFullTestApp, type TestApp } from './helpers.js'

type Login = Awaited<ReturnType<TestApp['loginAs']>>
type Phone = { endpoint: string; ecdh: ECDH; auth: Buffer }

let app: TestApp
let owner: Login
let packer: Login
const sent: { to: string; headers: Record<string, string>; body: Buffer }[] = []
const answers = new Map<string, number | Error>()
const phones = new Map<string, Phone>()

before(async () => {
  const keys = generateVAPIDKeys()
  Object.assign(process.env, {
    VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey,
    KAPSO_API_KEY: 'test-only', KAPSO_PHONE_NUMBER_ID: 'fixture', WHATSAPP_NOTIFY_NUMBER: '96500000000',
  })
  // Everything up to the network is real: the encryption, the signature and the request.
  mock.method(https, 'request', (options: { hostname: string; path: string; headers: Record<string, string> }, answer: (response: EventEmitter) => void) => {
    const request = new EventEmitter()
    let body: Buffer = Buffer.alloc(0)
    return Object.assign(request, {
      write: (chunk: Buffer) => { body = chunk },
      end: () => {
        const to = `https://${options.hostname}${options.path}`
        sent.push({ to, headers: options.headers, body })
        const result = answers.get(to) ?? 201
        if (result instanceof Error) return request.emit('error', result)
        const response = Object.assign(new EventEmitter(), { statusCode: result, headers: {} })
        answer(response)
        response.emit('end')
      },
    })
  })
  app = await createFullTestApp()
  app.db.exec('UPDATE products SET price=12.345 WHERE id=2')
  owner = await app.loginAs('owner')
  packer = await app.loginAs('staff', ['view_orders'])
})
after(() => { mock.restoreAll(); app.server.close(); app.db.close() })
beforeEach(() => {
  app.db.exec('DELETE FROM push_subscriptions; DELETE FROM push_events; DELETE FROM orders')
  answers.clear()
  phones.clear()
  app.armada.deliveries.clear()
  app.armada.alerts.length = 0
  app.armada.wallet.balance = 10
})

const request = ({ token }: Pick<Login, 'token'>, path: string, method: string, body: object) =>
  app.fetch(`/api/${path}`, { method, headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) })

function phone(name: string): Phone {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  const made = { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, ecdh, auth: randomBytes(16) }
  phones.set(made.endpoint, made)
  return made
}

function turnOn(login: Pick<Login, 'token'>, { endpoint, ecdh, auth }: Phone, locale = 'en') {
  return request(login, 'admin/push', 'PUT', { endpoint, locale, keys: { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') } })
}

/** Reads a push the way a browser does (RFC 8291). */
function open({ to, body }: typeof sent[number]) {
  const { ecdh, auth } = phones.get(to)!
  const salt = body.subarray(0, 16)
  const senderKey = body.subarray(21, 21 + body[20])
  const content = body.subarray(21 + body[20])
  const secret = hkdfSync('sha256', ecdh.computeSecret(senderKey), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), senderKey]), 32)
  const derive = (info: string, length: number) => Buffer.from(hkdfSync('sha256', Buffer.from(secret), salt, `Content-Encoding: ${info}\0`, length))
  const decipher = createDecipheriv('aes-128-gcm', derive('aes128gcm', 16), derive('nonce', 12))
  decipher.setAuthTag(content.subarray(-16))
  const text = Buffer.concat([decipher.update(content.subarray(0, -16)), decipher.final()]).toString()
  return JSON.parse(text.slice(0, text.lastIndexOf('\x02'))) as { title: string; body: string; locale: string; tag: string; url: string }
}

/** The pushes that one action causes. */
async function pushes(action: () => unknown) {
  sent.length = 0
  await action()
  for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve))
  return sent.map(push => ({ to: push.to.split('/').pop(), ...open(push) }))
}

function packed(id: number) {
  app.db.prepare(`INSERT INTO orders (id, user_id, total, status, payment_status, delivery_id, delivery_status) VALUES (?, 1, 12, 'packed', 'paid', ?, 'pending')`).run(id, `D${id}`)
}
let webhooks = 0
const armada = (topic: string, body: object, id = `wh_${++webhooks}`) => app.fetch('/api/delivery/webhook', {
  method: 'POST', headers: { 'x-armada-webhook-topic': topic, 'x-armada-webhook-id': id }, body: JSON.stringify(body),
})

it('turns notifications on and off for one device of a staff member who can view orders', async () => {
  const device = phone('own'), other = phone('other')
  const status = async (login: Login) => (await (await request(login, 'admin/push/status', 'POST', { endpoint: device.endpoint, locale: 'en' })).json() as { data: { key: string; on: boolean } }).data
  const reviewer = await app.loginAs('staff', ['manage_reviews'])
  const customer = await app.loginAs('customer')
  assert.equal((await turnOn({ token: '' }, device)).status, 401)
  assert.equal((await turnOn(customer, device)).status, 403)
  assert.equal((await turnOn(reviewer, device)).status, 403)
  assert.deepEqual(await status(packer), { key: process.env.VAPID_PUBLIC_KEY, on: false })

  assert.equal((await turnOn(packer, device)).status, 200)
  assert.equal((await turnOn(packer, other)).status, 200)
  assert.equal((await status(packer)).on, true)
  assert.equal((await status(owner)).on, false)
  // Someone else cannot turn it off, but the device moves to whoever turns it on next.
  await request(owner, 'admin/push', 'DELETE', { endpoint: device.endpoint })
  assert.equal((await status(packer)).on, true)
  assert.equal((await turnOn(owner, device)).status, 200)
  assert.equal((await status(packer)).on, false)
  assert.equal((await request(owner, 'admin/push', 'DELETE', { endpoint: device.endpoint })).status, 200)
  assert.deepEqual(app.db.prepare('SELECT endpoint FROM push_subscriptions').pluck().all(), [other.endpoint])
})

it('accepts only the push services of browsers and complete keys', async () => {
  for (const endpoint of ['https://web.push.apple.com/a', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://wns2-by3p.notify.windows.com/w/?token=a', 'https://fcm.googleapis.com/fcm/send/a']) {
    assert.equal(isPushEndpoint(endpoint), true, endpoint)
  }
  for (const endpoint of ['http://fcm.googleapis.com/a', 'https://localhost/a', 'https://169.254.169.254/a', 'https://evilgoogleapis.com/a', 'https://fcm.googleapis.com.evil.test/a', 'https://fcm.googleapis.com:8443/a', 'https://x@fcm.googleapis.com/a', 'a']) {
    assert.equal(isPushEndpoint(endpoint), false, endpoint)
    assert.equal((await turnOn(packer, { ...phone('bad'), endpoint })).status, 422, endpoint)
  }
  assert.equal((await turnOn(packer, { ...phone('short'), auth: randomBytes(4) })).status, 422)
})

it('sends one push per device when a cash order is confirmed, in the language of the device and without customer details', async () => {
  const reviewer = await app.loginAs('staff', ['view_orders'])
  await turnOn(owner, phone('owner'), 'ar')
  await turnOn(packer, phone('packer'))
  await turnOn(reviewer, phone('reviewer'))
  app.db.prepare('DELETE FROM staff_permissions WHERE user_id = ?').run(reviewer.userId)
  let id = 0
  const received = await pushes(async () => {
    const response = await app.fetch('/api/checkout', { method: 'POST', body: JSON.stringify({
      payment_method: 'cash_on_delivery', phone: '50000002', guest_email: 'guest@test.com', items: [{ product_id: 2, quantity: 1 }],
      address: { area: 'Salmiya', block: '1', street: 'Street 1', building: '1', city: 'Kuwait', country: 'Kuwait' },
    }) })
    const result = await response.json() as { data: { order_id: number }; error?: string }
    assert.equal(response.status, 200, result.error)
    id = result.data.order_id
  })
  const tag = received[0].tag
  assert.deepEqual(received.sort((a, b) => a.to!.localeCompare(b.to!)), [
    { to: 'owner', title: 'تم تأكيد الطلب', body: `الطلب رقم ${id}`, locale: 'ar', tag, url: `/admin/orders?order=${id}` },
    { to: 'packer', title: 'Order confirmed', body: `Order ${id}`, locale: 'en', tag, url: `/admin/orders?order=${id}` },
  ])
  assert.match(sent[0].headers.Authorization, /^vapid t=/)
  assert.equal(app.armada.alerts.length, 1)
})

it('sends one push for an online payment that is reported twice', async () => {
  await turnOn(packer, phone('packer'))
  let id = 0
  assert.deepEqual(await pushes(async () => {
    const response = await request(await app.loginAs('customer'), 'checkout', 'POST', { items: [{ product_id: 2, quantity: 1 }], address_id: 1 })
    id = (await response.json() as { data: { order_id: number } }).data.order_id
  }), [])
  const report = () => app.fetch('/api/payment/webhook', { method: 'POST', body: JSON.stringify({ requested_order_id: String(id), track_id: 'track_push', result: 'CAPTURED' }) })
  const received = await pushes(async () => {
    await Promise.all([report(), report()])
    for (let i = 0; i < 50 && app.db.prepare('SELECT status FROM orders WHERE id = ?').pluck().get(id) !== 'confirmed'; i++) await new Promise(resolve => setTimeout(resolve, 10))
    await report()
  })
  assert.deepEqual(received.map(push => push.body), [`Order ${id}`])
})

it('sends one push for a failed delivery and one for a low wallet, also when Armada repeats the webhook', async () => {
  await turnOn(packer, phone('packer'))
  packed(18)
  app.armada.deliveries.set('D18', { code: 'D18', status: 'failed' })
  const failed = await pushes(async () => {
    await armada('order.updated', { code: 'D18', status: 'failed' }, 'wh_failed')
    await armada('order.updated', { code: 'D18', status: 'failed' }, 'wh_failed')
    await armada('delivery.failed', { code: 'D18' })
  })
  assert.deepEqual(failed.map(({ title, body, url }) => ({ title, body, url })), [{ title: 'Delivery failed', body: 'Order 18', url: '/admin/orders?order=18' }])

  assert.deepEqual(await pushes(() => armada('wallet.balance_low', {})), [])
  app.armada.wallet.balance = 1
  const low = await pushes(async () => {
    await armada('wallet.balance_low', {}, 'wh_low')
    await armada('wallet.balance_low', {}, 'wh_low')
  })
  assert.deepEqual(low.map(({ title, url }) => ({ title, url })), [{ title: 'Low Armada wallet balance', url: '/admin?alert=wallet' }])
  assert.equal(app.armada.alerts.length, 2)
})

it('sends nothing when an order goes back to Confirmed for another courier', async () => {
  await turnOn(packer, phone('packer'))
  app.db.prepare(`INSERT INTO orders (id, user_id, total, status, payment_status) VALUES (18, 1, 12, 'delivery_failed', 'paid')`).run()
  assert.deepEqual(await pushes(() => changeOrder(18, { status: 'confirmed' }, { staffId: packer.userId })), [])
  packed(19)
  app.db.prepare("UPDATE orders SET delivery_status = 'canceled' WHERE id = 19").run()
  assert.deepEqual(await pushes(() => releaseBooking(19)), [])
  assert.equal(app.db.prepare('SELECT status FROM orders WHERE id = 19').pluck().get(), 'confirmed')
})

it('sends what the last stop left behind, once and only while it is recent', async () => {
  await turnOn(packer, phone('packer'))
  app.db.exec(`INSERT INTO push_events (kind, created_at) VALUES ('wallet_low', datetime('now')), ('wallet_low', datetime('now', '-2 hours'))`)
  assert.equal((await pushes(() => {
    startPush()
    assert.equal(sent.length, 0, 'The server must finish starting first')
  })).length, 1)
  assert.deepEqual(await pushes(startPush), [])
})

it('sends nothing for a change that is rolled back', async () => {
  await turnOn(packer, phone('packer'))
  packed(18)
  assert.deepEqual(await pushes(() => assert.throws(() => getDb().transaction(() => {
    startOrder(18, undefined, 'cash_on_delivery')
    throw new Error('Out of stock')
  })(), /Out of stock/)), [])
})

it('removes a device that is gone, keeps one that is unreachable, and still updates the order and WhatsApp', async () => {
  for (const [name, answer] of [['gone', 410], ['missing', 404], ['busy', 503], ['offline', new Error('Socket timeout')], ['fine', 201]] as const) {
    const device = phone(name)
    await turnOn(packer, device)
    answers.set(device.endpoint, answer)
  }
  packed(18)
  app.armada.deliveries.set('D18', { code: 'D18', status: 'failed' })
  assert.equal((await pushes(() => armada('order.updated', { code: 'D18', status: 'failed' }))).length, 5)
  assert.equal(app.db.prepare('SELECT status FROM orders WHERE id = 18').pluck().get(), 'delivery_failed')
  assert.equal(app.armada.alerts.length, 1)
  const left = app.db.prepare('SELECT endpoint FROM push_subscriptions ORDER BY id').pluck().all() as string[]
  assert.deepEqual(left.map(endpoint => endpoint.split('/').pop()), ['busy', 'offline', 'fine'])
})

it('removes the devices of a disabled staff member', async () => {
  const leaver = await app.loginAs('staff', ['view_orders'])
  await turnOn(leaver, phone('leaver'))
  await turnOn(packer, phone('packer'))
  assert.equal((await request(owner, `admin/staff/${leaver.userId}`, 'PATCH', { disabled: true })).status, 200)
  assert.deepEqual(app.db.prepare('SELECT user_id FROM push_subscriptions').pluck().all(), [packer.userId])
  assert.equal((await turnOn(leaver, phone('again'))).status, 401)
})

it('works without keys: nothing can be turned on and orders continue', async () => {
  await turnOn(packer, phone('packer'))
  packed(18)
  app.armada.deliveries.set('D18', { code: 'D18', status: 'failed' })
  const { VAPID_PRIVATE_KEY } = process.env
  delete process.env.VAPID_PRIVATE_KEY
  try {
    const status = await request(packer, 'admin/push/status', 'POST', { locale: 'en' })
    assert.deepEqual((await status.json() as { data: object }).data, { key: null, on: false })
    assert.equal((await turnOn(packer, phone('second'))).status, 503)
    assert.deepEqual(await pushes(() => armada('order.updated', { code: 'D18', status: 'failed' })), [])
    assert.equal(app.db.prepare('SELECT status FROM orders WHERE id = 18').pluck().get(), 'delivery_failed')
  } finally { process.env.VAPID_PRIVATE_KEY = VAPID_PRIVATE_KEY }
})
