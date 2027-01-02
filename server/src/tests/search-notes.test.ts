import assert from 'node:assert/strict'
import { it } from 'node:test'
import { createFullTestApp, type TestApp } from './helpers.js'

process.env.ELASTICSEARCH_URL = 'http://127.0.0.1:1'

const details = {
  top: { en: 'Bergamot', ar: 'برغموت' }, heart: { en: 'Jasmine', ar: 'ياسمين' },
  base: { en: 'Sandalwood', ar: 'صندل' }, usage: { en: 'Spray' },
}
const replacement = { heart: { en: 'Rose', ar: 'وَرْد' } }

async function staffEditor(app: TestApp) {
  const { token } = await app.loginAs('staff', ['edit_products_and_stock'])
  return async (details_version: number, details: object) => {
    const res = await app.fetch('/api/admin/products/1', {
      method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ details_version, details }),
    })
    assert.equal(res.status, 200)
  }
}

it('finds only the current fragrance notes in both languages in suggestions and products', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const save = await staffEditor(app)
  const check = async (query: string, expected: number[]) => {
    for (const path of ['products', 'search/suggest']) {
      const res = await app.fetch(`/api/${path}?q=${encodeURIComponent(query)}`)
      assert.equal(res.status, 200)
      const { data } = await res.json() as { data: { id: number }[] }
      assert.deepEqual(data.map(p => p.id), expected, `${path}: ${query}`)
    }
  }

  await save(0, details)
  for (const query of ['Bergamot', 'برغموت', 'Jasmine', 'ياسمين', 'Sandalwood', 'صندل']) await check(query, [1])
  await check('Spray', [])
  app.db.exec("UPDATE products SET name_ar='عُـود ٤٢' WHERE id=1")
  await save(1, replacement)
  for (const query of ['Jasmine', 'ياسمين']) await check(query, [])
  for (const query of ['rose', 'ورد', 'عود', 'عُود ۴۲ rose']) await check(query, [1])
  await check('مسك ورد', [])
})

it('indexes both languages on sync and staff edits and searches the note fields', async t => {
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close() })
  const { getEsClient, syncIndex } = await import('../../lib/elasticsearch.js')
  const client = getEsClient()!
  t.mock.method(client.indices, 'exists', async () => true)
  t.mock.method(client.indices, 'putMapping', async () => ({}))
  type Product = { id: number; notes_ar: string; notes_en: string }
  let product: Product | undefined, updated: Product | undefined
  const queries: string[] = []
  t.mock.method(client, 'bulk', async ({ operations }: { operations: Product[] }) => {
    product = operations.find(doc => doc.id === 1)
    return { errors: false }
  })
  t.mock.method(client, 'index', async ({ document }: { document: Product }) => { updated = document })
  t.mock.method(client, 'search', async ({ query }: { query?: object }) => {
    if (query) queries.push(JSON.stringify(query))
    return { _shards: { failed: 0 }, hits: { hits: [] } }
  })

  const save = await staffEditor(app)
  await save(0, details)
  await syncIndex()
  assert.ok(product)
  assert.equal(product.notes_en, 'Bergamot Jasmine Sandalwood')
  assert.equal(product.notes_ar, 'برغموت ياسمين صندل')
  assert.ok(!JSON.stringify(product).includes('Spray'))
  await save(1, replacement)
  assert.ok(updated)
  assert.equal(updated.notes_en, 'Rose')
  assert.equal(updated.notes_ar, 'وَرْد')

  await app.fetch('/api/products?q=rose')
  assert.ok(queries.length)
  for (const query of queries) {
    assert.match(query, /"notes_en"/)
    assert.match(query, /"notes_ar"/)
  }
})
