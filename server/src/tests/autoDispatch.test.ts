import { describe, it, before, beforeEach, after } from 'node:test'
import assert from 'node:assert'
import Database from 'better-sqlite3'
import { setTestDb } from '../../db/index.js'

process.env.ARMADA_API_KEY = 'test-armada-key'
process.env.ARMADA_API_SECRET = 'test-armada-secret'
process.env.ARMADA_BRANCH_QURAIN = 'q'.repeat(24)

const originalFetch = globalThis.fetch
const db = new Database(':memory:')

function stubArmada(status: number, body: unknown) {
  globalThis.fetch = (async () => new Response(JSON.stringify(body), { status })) as typeof fetch
}

function deliveryColumns() {
  return db.prepare('SELECT delivery_id, delivery_status, delivery_tracking_url FROM orders WHERE id = 1').get()
}

before(() => {
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, name_en TEXT, phone TEXT);
    CREATE TABLE addresses (id INTEGER PRIMARY KEY, street TEXT, city TEXT, area TEXT, block TEXT, building TEXT, floor TEXT, apartment TEXT, latitude REAL, longitude REAL);
    CREATE TABLE orders (id INTEGER PRIMARY KEY, user_id INTEGER, address_id INTEGER, status TEXT, upi_status TEXT, total REAL, shipping_fee REAL,
      shipping_address TEXT, delivery_id TEXT, delivery_status TEXT, delivery_tracking_url TEXT, delivery_branch TEXT, delivery_fee REAL);
    INSERT INTO users VALUES (1, 'Customer', '+96550000000');
    INSERT INTO addresses VALUES (1, '5', 'Kuwait', 'Salmiya', '10', '7', NULL, NULL, NULL, NULL);
  `)
  setTestDb(db)
})

beforeEach(() => {
  db.exec(`DELETE FROM orders; INSERT INTO orders (id, user_id, address_id, status, upi_status, total, shipping_fee) VALUES (1, 1, 1, 'confirmed', 'paid', 25.5, 2)`)
})

after(() => {
  globalThis.fetch = originalFetch
  db.close()
})

describe('autoDispatchToArmada', () => {
  it('does not repeat a booking after losing the provider response', async () => {
    const { autoDispatchToArmada } = await import('../../lib/autoDispatch.js')
    let attempts = 0
    globalThis.fetch = async () => { attempts++; throw new Error('Connection closed') }
    await autoDispatchToArmada(1)
    await autoDispatchToArmada(1)
    assert.strictEqual(attempts, 1)
    assert.deepStrictEqual(deliveryColumns(), { delivery_id: 'reserving', delivery_status: 'booking_unknown', delivery_tracking_url: null })
  })

  it('sends the purchased address with unit details, even after a saved address changes', async () => {
    const { autoDispatchToArmada } = await import('../../lib/autoDispatch.js')
    const original = { street: 'Old street', area: 'Salwa', block: '9', building: '12', floor: '4', apartment: '42' }
    db.prepare('UPDATE orders SET shipping_address = ?').run(JSON.stringify({ ...original, phone: '+96550000002' }))
    let destination
    globalThis.fetch = async (_, init) => {
      destination = JSON.parse(String(init?.body)).destination
      return Response.json({ code: 'ABC', status: 'pending' })
    }
    await autoDispatchToArmada(1)
    assert.deepStrictEqual(destination, { ...original, contact_name: 'Customer', contact_phone: '+96550000002' })
  })

  it('releases the reserving claim and returns the failure warning when Armada rejects the delivery', async () => {
    const { autoDispatchToArmada, DISPATCH_FAILED_BLOCK } = await import('../../lib/autoDispatch.js')
    stubArmada(400, { message: 'rejected' })

    assert.strictEqual(await autoDispatchToArmada(1), DISPATCH_FAILED_BLOCK)
    assert.deepStrictEqual(deliveryColumns(), { delivery_id: null, delivery_status: null, delivery_tracking_url: null })
  })

  it('stores the delivery and returns the tracking block on success', async () => {
    const { autoDispatchToArmada } = await import('../../lib/autoDispatch.js')
    stubArmada(200, { code: 'ABC123', status: 'pending', delivery_fee: 2, logistics: { tracking_url: 'https://track/abc' } })

    const block = await autoDispatchToArmada(1)
    assert.match(block ?? '', /https:\/\/track\/abc/)
    assert.deepStrictEqual(deliveryColumns(), { delivery_id: 'ABC123', delivery_status: 'pending', delivery_tracking_url: 'https://track/abc' })
  })

  it('does nothing for an order that is already claimed', async () => {
    const { autoDispatchToArmada } = await import('../../lib/autoDispatch.js')
    db.prepare("UPDATE orders SET delivery_id = 'reserving' WHERE id = 1").run()

    assert.strictEqual(await autoDispatchToArmada(1), null)
  })
})
