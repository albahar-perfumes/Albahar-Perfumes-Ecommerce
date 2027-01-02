import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createFullTestApp, type TestApp } from './helpers.js'

describe('Public product selection', () => {
  let app: TestApp
  before(async () => {
    app = await createFullTestApp()
    app.db.exec(`UPDATE products SET sku='PERF-DISCOVERY', featured=1 WHERE id=2;
      INSERT INTO sales(name,type,value,starts_at) VALUES ('Winter','fixed',300,'2020-01-01T00:00:00.000Z');
      INSERT INTO sale_targets(sale_id,product_id) VALUES (last_insert_rowid(),2)`)
  })
  after(() => {
    app.server.close()
    app.db.close()
  })

  it('gives quick add the available quantity only when no size is required', async () => {
    type Item = { id: number; has_variants: boolean; available_quantity?: number }
    for (const path of ['/', '/featured']) {
      const response = await app.fetch(`/api/products${path}`)
      const { data } = await response.json() as { data: Item[] }
      const oud = data.find(item => item.id === 1)
      const musk = data.find(item => item.id === 2)
      assert.equal(oud?.has_variants, true)
      assert.equal(oud?.available_quantity, undefined)
      assert.equal(musk?.has_variants, false)
      assert.equal(musk?.available_quantity, 5)
      if (path === '/') assert.equal(data.find(item => item.id === 3)?.available_quantity, 0)
    }
    for (const slug of ['test-oud', 'test-musk']) {
      const response = await app.fetch(`/api/products/${slug}`)
      const { data } = await response.json() as { data: Item }
      assert.equal(data.has_variants, slug === 'test-oud')
    }
  })

  it('matches the exact SKU in both the page and count, with current public prices and stock', async () => {
    const result = await app.fetch('/api/products?sku=PERF-DISCOVERY')
    const { data, total } = await result.json() as { data: Record<string, unknown>[]; total: number }
    assert.equal(total, 1)
    assert.equal(data.length, 1)
    assert.equal(data[0].sku, 'PERF-DISCOVERY')
    assert.equal(data[0].price, 1200)
    assert.equal(data[0].list_price, 1500)
    assert.equal(data[0].in_stock, true)
    assert.ok(!('stock' in data[0]) && !('wholesale_price' in data[0]))

    for (const query of ['PERF-DISC', 'PERF-%25', 'unknown', 'PERF-DISCOVERY&category=1', 'TEST-003&in_stock=1']) {
      const response = await app.fetch(`/api/products?sku=${query}`)
      assert.deepEqual(await response.json(), { ok: true, data: [], total: 0 })
    }
    for (const query of ['', 'TEST-001&sku=TEST-002']) {
      assert.equal((await app.fetch(`/api/products?sku=${query}`)).status, 400)
    }
  })

  it('gives page editors every product in the order, and at the prices and stock, of the public list', async () => {
    const read = async (path: string) => (await (await app.fetch(`/api/products${path}`)).json() as { data: Record<string, unknown>[] }).data
    const choices = await read('/all/choices')
    assert.deepEqual(choices.map(p => [p.id, p.in_stock]), [[3, false], [2, true], [1, true]])
    assert.deepEqual(choices, (await read('?limit=100')).map(({ id, sku, slug, name_ar, name_en, images, price, in_stock }) => ({ id, sku, slug, name_ar, name_en, images, price, in_stock })))
  })

  it('paginates saved products within the requested IDs and rejects malformed batches', async () => {
    const result = await app.fetch('/api/products?ids=2,1,999&sort=price_asc&limit=1&offset=1')
    const { data, total } = await result.json() as { data: { id: number }[]; total: number }
    assert.deepEqual(data.map(p => p.id), [1])
    assert.equal(total, 2)
    for (const ids of ['', '0', '1,,2', '1anything', '9007199254740993', Array(101).fill('2').join(',')]) {
      assert.equal((await app.fetch(`/api/products?ids=${ids}`)).status, 400)
    }
  })
})
