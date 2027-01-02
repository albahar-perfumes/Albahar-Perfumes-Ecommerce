import { describe, it, beforeEach, type TestContext } from 'node:test'
import assert from 'node:assert'
import { once } from 'node:events'
import express from 'express'
import { notifyConfirmedOrder } from '../../lib/paymentOrchestrator.js'
import { buildOrderNotification, sendWhatsAppNotification } from '../../lib/whatsapp.js'
import contact from '../../routes/contact.js'
import { createTestDb } from './helpers.js'

const originalFetch = globalThis.fetch

const KAPSO_ENV = ['KAPSO_API_KEY', 'KAPSO_PHONE_NUMBER_ID', 'KAPSO_TEMPLATE_NAME', 'KAPSO_ORDER_TEMPLATE_NAME', 'WHATSAPP_NOTIFY_NUMBER']

const sent = () => Response.json({ messaging_product: 'whatsapp', messages: [{ id: 'wamid.test' }] })
const windowClosed = () => Response.json(
  { error: { message: 'Cannot send non-template messages outside the 24-hour window.', type: 'MessageError', code: 131047 } },
  { status: 422 },
)

interface SentRequest {
  url: string
  headers: Headers
  body: {
    to: string
    type: string
    text?: { body: string }
    template?: { name: string; language: { code: string }; components: { parameters: { text: string }[] }[] }
  }
}

// Replaces fetch with a stub answering from `responses` in order (the last
// one repeats) and returns the requests it captured.
function stubKapso(...responses: (() => Response)[]): SentRequest[] {
  const requests: SentRequest[] = []
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    requests.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) })
    return (responses[requests.length - 1] ?? responses[responses.length - 1])()
  }) as typeof fetch
  return requests
}

beforeEach(() => {
  globalThis.fetch = originalFetch
  for (const key of KAPSO_ENV) delete process.env[key]
  process.env.KAPSO_API_KEY = 'test-api-key'
  process.env.KAPSO_PHONE_NUMBER_ID = '647015955153740'
  process.env.WHATSAPP_NOTIFY_NUMBER = '+965 1234 5678'
})

it('uses the saved Kuwait guest name in the owner alert and template when an email is reused', async (t) => {
  const db = createTestDb()
  t.after(() => db.close())
  db.exec(`INSERT INTO users (id,email,password_hash,name_ar,name_en) VALUES (1,'guest@example.test','','Sara','Sara')`)
  const insert = db.prepare('INSERT INTO orders (user_id,total,country,guest_locale,shipping_address) VALUES (1,15,?,?,?)')
  process.env.KAPSO_ORDER_TEMPLATE_NAME = 'store_alert'
  for (const [country, locale, recipient, name] of [
    ['KW', 'en', 'Sara', 'Sara'],
    ['KW', 'ar', 'Mariam', 'Mariam'],
    ['KW', null, 'Mariam', 'Sara'],
    ['SA', 'en', 'Mariam', 'Sara'],
    ['KW', 'en', undefined, 'Sara'],
  ] as const) {
    const id = Number(insert.run(country, locale, JSON.stringify({ recipient })).lastInsertRowid)
    const requests = stubKapso(windowClosed, sent)
    notifyConfirmedOrder(id)
    await new Promise<void>(resolve => setImmediate(resolve))
    assert.strictEqual(requests[0].body.text?.body.split('\n')[1], `العميل: ${name}`)
    assert.strictEqual(requests[1].body.template?.components[0].parameters[2].text, `${name} (guest@example.test)`)
  }
})

describe('buildOrderNotification', () => {
  it('fills the order template variables in template order, each on one line', () => {
    const { templateParams } = buildOrderNotification(
      { id: 42, total: 35.505 },
      { name_en: 'Ahmed', email: 'a@test.com' },
      [{ name_en: 'Oud Oil', quantity: 2, unit_price: 15 }, { name_en: 'Incense', quantity: 1, unit_price: 5.505 }],
      'Salmiya, Block 10',
      '🚚 تم إرسال الطلب للتوصيل\nكود التوصيل: A1B2',
    )
    assert.deepStrictEqual(templateParams, [
      '42',
      '35.505',
      'Ahmed (a@test.com)',
      'Oud Oil × 2 (15.000 KWD), Incense × 1 (5.505 KWD)',
      'Salmiya, Block 10',
      '🚚 تم إرسال الطلب للتوصيل | كود التوصيل: A1B2',
    ])
  })

  it('fills every order template variable even when details are missing', () => {
    const { templateParams } = buildOrderNotification({ id: 1, total: 10 }, undefined, [])
    assert.ok(templateParams.every((param) => param.length > 0), 'Meta rejects empty template variables')
  })

  it('trims a long product list so the template stays under Meta\'s body limit', () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ name_en: `Perfume number ${i}`, quantity: 1, unit_price: 10 }))
    const { templateParams } = buildOrderNotification({ id: 1, total: 600 }, { name_en: 'A', email: 'a@b' }, items, 'Salmiya')
    assert.ok(templateParams.join('').length <= 900)
  })
})

it('only accepts a contact request if the full message fits the available WhatsApp format', async (t) => {
  process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
  const server = express().use(express.json(), contact).listen(0, '127.0.0.1')
  t.after(() => { server.close() })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const message = 'm'.repeat(497) + 'END'
  const submit = (subject: string) => originalFetch(`http://127.0.0.1:${address.port}/contact`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'n'.repeat(100), email: 'a@store.test', phone: '50000002', subject, message }),
  })

  // The 891-character notification expands to 901 when flattened for the template.
  const longSubject = 's'.repeat(200)
  let requests = stubKapso(windowClosed, sent)
  const failed = await submit(longSubject)
  assert.strictEqual(failed.status, 503)
  assert.deepStrictEqual(await failed.json(), { ok: false, error: 'Failed to send message' })
  assert.deepStrictEqual(requests.map(r => r.body.type), ['text'])

  requests = stubKapso(sent)
  assert.strictEqual((await submit(longSubject)).status, 200)
  assert.ok(requests[0].body.text?.body.endsWith(message))

  requests = stubKapso(windowClosed, sent)
  assert.strictEqual((await submit(longSubject.slice(1))).status, 200)
  assert.ok(requests[1].body.template?.components[0].parameters[0].text.endsWith(message))
})

describe('sendWhatsAppNotification', () => {
  it('posts free-form text to every configured number with the API key', async () => {
    process.env.WHATSAPP_NOTIFY_NUMBER = '+965 1234 5678, 96587654321'
    const requests = stubKapso(sent)

    await sendWhatsAppNotification('Line 1\nLine 2')

    assert.strictEqual(requests[0].url, 'https://api.kapso.ai/meta/whatsapp/v24.0/647015955153740/messages')
    assert.strictEqual(requests[0].headers.get('X-API-Key'), 'test-api-key')
    assert.deepStrictEqual(requests.map((r) => r.body.to), ['96512345678', '96587654321'])
    assert.strictEqual(requests[0].body.text?.body, 'Line 1\nLine 2')
  })

  it('falls back to the template only for the number whose window is closed', async () => {
    process.env.WHATSAPP_NOTIFY_NUMBER = '96512345678,96587654321'
    process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
    const requests = stubKapso(sent, windowClosed, sent)

    await sendWhatsAppNotification('test')

    assert.deepStrictEqual(
      requests.map((r) => [r.body.to, r.body.type]),
      [['96512345678', 'text'], ['96587654321', 'text'], ['96587654321', 'template']],
    )
  })

  it('flattens the message onto one line for the template fallback', async () => {
    process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
    const requests = stubKapso(windowClosed, sent)

    await sendWhatsAppNotification('طلب جديد #42\n\nالمنتجات:\n- Oud Oil × 2\t(15.00 KWD)')

    assert.strictEqual(requests[1].body.template?.name, 'owner_alert')
    assert.strictEqual(requests[1].body.template?.language.code, 'ar')
    assert.strictEqual(
      requests[1].body.template?.components[0].parameters[0].text,
      'طلب جديد #42 | المنتجات: | - Oud Oil × 2 (15.00 KWD)',
    )
  })

  it('recognises Kapso\'s own closed-window rejection, which lacks Meta\'s error code', async () => {
    process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
    const kapsoWindowClosed = () => Response.json(
      { error: 'Cannot send non-template messages outside the 24-hour window.', next_steps: 'Send a WhatsApp template message to reopen the session.' },
      { status: 422 },
    )
    const requests = stubKapso(kapsoWindowClosed, sent)

    await sendWhatsAppNotification('test')

    assert.strictEqual(requests[1].body.type, 'template')
  })

  it('picks the six-variable order template for order alerts and the generic one otherwise', async () => {
    process.env.KAPSO_TEMPLATE_NAME = 'owner_alert'
    process.env.KAPSO_ORDER_TEMPLATE_NAME = 'store_alert'
    const order = buildOrderNotification({ id: 42, total: 35.5 }, { name_en: 'Ahmed', email: 'a@test.com' }, [])

    let requests = stubKapso(windowClosed, sent)
    await sendWhatsAppNotification(order)
    assert.strictEqual(requests[1].body.template?.name, 'store_alert')
    assert.strictEqual(requests[1].body.template?.components[0].parameters.length, 6)

    requests = stubKapso(windowClosed, sent)
    await sendWhatsAppNotification('✅ تم توصيل الطلب #42 بنجاح')
    assert.strictEqual(requests[1].body.template?.name, 'owner_alert')

    delete process.env.KAPSO_ORDER_TEMPLATE_NAME
    requests = stubKapso(windowClosed, sent)
    await sendWhatsAppNotification(order)
    assert.strictEqual(requests[1].body.template?.name, 'owner_alert')
    assert.strictEqual(requests[1].body.template?.components[0].parameters.length, 1)
  })

  describe('failures', () => {
    // Retry backoff resolves immediately so these tests don't sleep.
    const skipBackoff = (t: TestContext) => t.mock.method(globalThis, 'setTimeout', (fn: () => void) => { fn(); return 0 })

    it('retries rate limits but not permanent rejections', async (t) => {
      skipBackoff(t)
      let requests = stubKapso(() => Response.json({ error: 'Rate limit exceeded' }, { status: 429 }), sent)
      assert.equal(await sendWhatsAppNotification('test'), true)
      assert.strictEqual(requests.length, 2)

      requests = stubKapso(() => Response.json({ error: { message: 'Invalid API key', code: 401 } }, { status: 401 }))
      assert.equal(await sendWhatsAppNotification('test'), false)
      assert.strictEqual(requests.length, 1)

      requests = stubKapso(windowClosed)
      await sendWhatsAppNotification('test')
      assert.strictEqual(requests.length, 1, 'a closed window with no template configured is permanent')
    })

    it('does not throw when the network is down', async (t) => {
      skipBackoff(t)
      globalThis.fetch = (async () => { throw new Error('fetch failed: ENOTFOUND api.kapso.ai') }) as typeof fetch
      await assert.doesNotReject(sendWhatsAppNotification('test'))
    })
  })
})
