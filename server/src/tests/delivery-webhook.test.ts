import { describe, it, before, beforeEach, after } from 'node:test'
import assert from 'node:assert'
import express from 'express'
import { createServer, type Server } from 'node:http'
import Database from 'better-sqlite3'
import { setTestDb } from '../../db/index.js'
import deliveryRoutes from '../../routes/delivery.js'

// Keep WhatsApp side effects inert.
for (const key of ['KAPSO_API_KEY', 'KAPSO_PHONE_NUMBER_ID', 'WHATSAPP_NOTIFY_NUMBER', 'ARMADA_WEBHOOK_SECRET']) {
  delete process.env[key]
}

const db = new Database(':memory:')
let server: Server
let port: number
let webhookSeq = 0

// Posts an Armada-shaped webhook (headers + payload per docs.armadadelivery.com/v2/webhooks).
async function postWebhook(topic: string, body: Record<string, unknown>) {
  const res = await fetch(`http://127.0.0.1:${port}/api/delivery/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-armada-webhook-topic': topic, 'x-armada-webhook-id': `wh_${++webhookSeq}` },
    body: JSON.stringify(body),
  })
  assert.strictEqual(res.status, 200)
}

function order(id: number) {
  return db.prepare('SELECT status, delivery_id, delivery_status, delivery_tracking_url FROM orders WHERE id = ?').get(id)
}

before(async () => {
  db.exec(`CREATE TABLE orders (id INTEGER PRIMARY KEY, status TEXT, delivery_id TEXT, delivery_status TEXT, delivery_tracking_url TEXT)`)
  setTestDb(db)
  const app = express()
  app.use(express.json())
  app.use('/api', deliveryRoutes)
  server = createServer(app)
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  port = (server.address() as { port: number }).port
})

beforeEach(() => {
  db.exec(`DELETE FROM orders;
    INSERT INTO orders VALUES (18, 'confirmed', '8415615A15', 'pending', 'https://track/old');
    INSERT INTO orders VALUES (19, 'confirmed', NULL, NULL, NULL);`)
})

after(() => {
  server.close()
  db.close()
})

describe('POST /delivery/webhook', () => {
  it('ignores delayed events and obsolete delivery codes after completion', async () => {
    await postWebhook('delivery.completed', { code: '8415615A15' })
    await postWebhook('delivery.accepted', { code: '8415615A15', trackingLink: 'https://track/stale' })
    await postWebhook('delivery.pending', { code: 'OLD', reference: 'ALB-18' })
    assert.deepStrictEqual(order(18), { status: 'delivered', delivery_id: '8415615A15', delivery_status: 'completed', delivery_tracking_url: 'https://track/old' })
  })

  it('matches the stored delivery code (payload id is Armada-internal) and keeps the code', async () => {
    await postWebhook('delivery.completed', { id: '670f2a4e1f6b3c0012abcd12', code: '8415615A15', reference: 'ALB-18', status: 'completed' })

    assert.deepStrictEqual(order(18), { status: 'delivered', delivery_id: '8415615A15', delivery_status: 'completed', delivery_tracking_url: 'https://track/old' })
  })

  it('falls back to the ALB-<orderId> reference and stores the code and tracking link', async () => {
    await postWebhook('delivery.en_route', { id: '670f2a4e1f6b3c0012abcd13', code: 'NEWCODE', reference: 'ALB-19', trackingLink: 'https://track/new' })

    assert.deepStrictEqual(order(19), { status: 'shipped', delivery_id: 'NEWCODE', delivery_status: 'en_route', delivery_tracking_url: 'https://track/new' })
  })

  it('reads the status from the payload for order.updated webhooks (dashboard test shape)', async () => {
    await postWebhook('order.updated', { code: '8415615A15', status: 'completed' })

    assert.deepStrictEqual(order(18), { status: 'delivered', delivery_id: '8415615A15', delivery_status: 'completed', delivery_tracking_url: 'https://track/old' })
  })

  it('ignores deliveries that match no order', async () => {
    await postWebhook('delivery.completed', { id: '670f2a4e1f6b3c0012abcd14', code: 'UNKNOWN', reference: 'order-100245' })

    assert.deepStrictEqual(order(18), { status: 'confirmed', delivery_id: '8415615A15', delivery_status: 'pending', delivery_tracking_url: 'https://track/old' })
  })
})
