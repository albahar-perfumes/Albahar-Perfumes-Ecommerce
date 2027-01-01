import { it } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createFullTestApp } from './helpers.js'

it('answers from SQL while Elasticsearch is down, then rebuilds the index and returns to it', async t => {
  let up = false, index: { mappings: { properties: { name_ar: { analyzer?: string } } } } | undefined
  let calls: string[] = []
  const names = new Map<string, string>()
  let hits = ['2'], removed: string[] = [], refused = false, incomplete = false
  let slow = false, release = () => {}
  const elastic = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const body = Buffer.concat(chunks).toString(), path = req.url!.split('?')[0]
    calls.push(`${req.method} ${path}`)
    res.setHeader('x-elastic-product', 'Elasticsearch').setHeader('content-type', 'application/json')
    const answer = (status: number, data: object = {}) => { res.statusCode = status; res.end(req.method === 'HEAD' ? '' : JSON.stringify(data)) }
    if (req.method === 'HEAD' && slow) await new Promise<void>(resolve => { release = resolve })
    if (!up) return answer(503)
    if (req.method === 'PUT' && path === '/products') { index = JSON.parse(body); return answer(200) }
    if (path === '/_bulk') {
      const lines = body.trim().split('\n').map(line => JSON.parse(line))
      removed = lines.flatMap(line => line.delete?._id ?? [])
      lines.forEach((line, i) => { if (line.index) names.set(line.index._id, lines[i + 1].name_en) })
      return answer(200, { errors: refused, items: [] })
    }
    if (!index) return answer(404)
    if (path.startsWith('/products/_doc/') && req.method === 'PUT') {
      const { name_en } = JSON.parse(body) as { name_en: string }
      names.set(path.split('/').at(-1)!, name_en)
    }
    if (path.endsWith('/_search')) return answer(200, { timed_out: incomplete, _shards: { failed: 0 }, hits: { hits: hits.map(_id => ({ _id })) } })
    answer(200)
  }).listen(0, '127.0.0.1')
  await once(elastic, 'listening')
  process.env.ELASTICSEARCH_URL = `http://127.0.0.1:${(elastic.address() as AddressInfo).port}`
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close(); elastic.close(); elastic.closeAllConnections() })
  const { syncIndex } = await import('../../lib/elasticsearch.js')
  const warnings = t.mock.method(console, 'warn', (..._args: unknown[]) => {}).mock
  t.mock.timers.enable({ apis: ['setTimeout'] })
  app.db.exec("UPDATE products SET name_en='Rosewood' WHERE id=1")

  const search = async () => {
    calls = []
    const res = await app.fetch('/api/products?q=rosewood')
    return (await res.json() as { data: { id: number }[] }).data.map(p => p.id)
  }
  const until = async (done: () => boolean) => {
    for (let i = 0; !done(); i++) {
      assert.ok(i < 2000, calls.join(', '))
      await new Promise(resolve => { setImmediate(resolve) })
    }
  }
  // SQL finds product 1. The stand-in always answers with product 2.
  const returnsToElasticsearch = async () => {
    calls = []
    t.mock.timers.tick(30_000)
    await until(() => calls.includes('PUT /_bulk') || calls.includes('POST /_bulk'))
    let ids = await search()
    for (let i = 0; ids[0] !== 2 && i < 50; i++) ids = await search()
    assert.deepEqual(ids, [2])
    assert.equal(index?.mappings.properties.name_ar.analyzer, 'arabic_analyzer')
  }

  // Down when the app starts.
  await syncIndex()
  assert.deepEqual([await search(), calls], [[1], []])
  up = true
  await returnsToElasticsearch()

  // Down later. Only the first search asks it. An edit made meanwhile reaches the index afterwards.
  up = false
  assert.deepEqual([await search(), calls], [[1], ['POST /products/_search']])
  assert.deepEqual([await search(), calls], [[1], []])
  app.db.exec("UPDATE products SET name_en='Rosewood oil' WHERE id=1")
  up = true
  await returnsToElasticsearch()
  assert.equal(names.get('1'), 'Rosewood oil')

  // It lost its data, and a staff edit is the first to notice.
  index = undefined
  calls = []
  const { token } = await app.loginAs('owner')
  const edit = await app.fetch('/api/admin/products/1', { method: 'PUT', body: JSON.stringify({ name_en: 'Rosewood' }), headers: { Authorization: `Bearer ${token}` } })
  assert.equal(edit.status, 200)
  await until(() => calls.includes('HEAD /products'))
  let ids = await search()
  for (let i = 0; ids[0] !== 1 && i < 50; i++) ids = await search()
  assert.deepEqual(ids, [1])
  assert.ok(!calls.some(call => call.includes('/_doc')), 'the edit must not create the index')
  await returnsToElasticsearch()

  // A product deleted while it is down leaves the index afterwards.
  const { lastInsertRowid } = app.db.prepare("INSERT INTO products (sku, slug, name_ar, name_en, description_ar, description_en, price) VALUES ('GONE', 'gone', 'محذوف', 'Gone', '', '', 1)").run()
  up = false
  calls = []
  const gone = await app.fetch(`/api/admin/products/${lastInsertRowid}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
  assert.equal(gone.status, 200)
  await until(() => calls.includes('HEAD /products'))
  ids = await search()
  for (let i = 0; ids[0] !== 1 && i < 50; i++) ids = await search()
  assert.deepEqual(ids, [1])
  up = true
  hits = ['2', String(lastInsertRowid)]
  await returnsToElasticsearch()
  assert.deepEqual(removed, [String(lastInsertRowid)])

  // Two quick edits while it is slow. The index keeps the last one.
  hits = ['2']
  calls = []
  slow = true
  const rename = (name_en: string) => app.fetch('/api/admin/products/1', { method: 'PUT', body: JSON.stringify({ name_en }), headers: { Authorization: `Bearer ${token}` } })
  await rename('Rosewood first')
  await until(() => calls.includes('HEAD /products'))
  await rename('Rosewood last')
  slow = false
  release()
  await until(() => calls.filter(call => call === 'PUT /products/_doc/1').length === 2)
  assert.equal(names.get('1'), 'Rosewood last')

  // An incomplete answer or index is not used.
  incomplete = true
  refused = true
  assert.deepEqual(await search(), [1])
  incomplete = false
  warnings.resetCalls()
  t.mock.timers.tick(30_000)
  await until(() => warnings.calls.some(call => call.arguments.includes('some products were refused')))
  assert.deepEqual(await search(), [1])
  refused = false
  await returnsToElasticsearch()
})

it('puts the best match first on every page unless a sort is chosen, and allows typos only when nothing matches', async t => {
  let hits = ['1', '2'], searches = 0, last = ''
  const elastic = createServer((req, res) => {
    res.setHeader('x-elastic-product', 'Elasticsearch').setHeader('content-type', 'application/json')
    let body = ''
    req.on('data', chunk => { body += chunk }).on('end', () => {
      if (req.url!.includes('/_search')) { searches++; last = body }
      res.end(req.method === 'HEAD' ? '' : JSON.stringify({ errors: false, items: [], _shards: { failed: 0 }, hits: { hits: hits.map(_id => ({ _id })) } }))
    })
  }).listen(0, '127.0.0.1')
  await once(elastic, 'listening')
  const { getEsClient, syncIndex } = await import('../../lib/elasticsearch.js')
  const pool = getEsClient()!.connectionPool
  await pool.empty()
  pool.addConnection(`http://127.0.0.1:${(elastic.address() as AddressInfo).port}`)
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close(); elastic.close(); elastic.closeAllConnections() })
  app.db.exec(`UPDATE products SET price=CASE id WHEN 1 THEN 9 ELSE 3 END;
    UPDATE product_variants SET price=CASE product_id WHEN 1 THEN 9 ELSE 3 END`)
  await syncIndex()
  const list = async (path: string) => (await (await app.fetch(path)).json() as { data: { id: number }[] }).data.map(p => p.id)

  assert.deepEqual(await list('/api/products?q=rosewood'), [1, 2])
  assert.deepEqual(await list('/api/products?q=rosewood&limit=1&offset=1'), [2])
  assert.deepEqual(await list('/api/search/suggest?q=rosewood'), [1, 2])
  assert.deepEqual(await list('/api/products?q=rosewood&sort=price_asc'), [2, 1])
  assert.deepEqual(await list('/api/products?q=rosewood&sort=price_desc'), [1, 2])

  searches = 0
  await list('/api/products?q=rosewood')
  assert.equal(searches, 1)
  await list('/api/products?q=QA.843%2FA')
  assert.ok(last.includes('"sku":{"value":"QA.843/A"'), last)

  // An exact code comes first, also one that looks like a size.
  app.db.exec("UPDATE products SET sku='EX-12G' WHERE id=2")
  hits = ['3', '2']
  for (const path of ['/api/products', '/api/search/suggest']) assert.deepEqual(await list(`${path}?q=ex-12g`), [2, 3])

  // The code of a size gives that size with its own price and stock, even when another size is available.
  app.db.exec(`UPDATE product_variants SET stock=5 WHERE product_id=1;
    INSERT INTO product_variants (product_id, sku, name_ar, name_en, price, stock) VALUES (1, 'EX-SIZE-30', '30 مل', '30 ml', 77, 0), (1, 'EX-SIZE-١٥', '15 مل', '15 ml', 55, 3)`)
  const sizes = async (path: string) => (await (await app.fetch(path)).json() as { data: { id: number; price: number; in_stock: boolean; variant_name_en: string }[] }).data
    .map(({ id, price, in_stock, variant_name_en }) => [id, price, in_stock, variant_name_en])
  for (const path of ['/api/products', '/api/search/suggest']) {
    assert.deepEqual(await sizes(`${path}?q=ex-size-30`), [[1, 77, false, '30 ml']])
    assert.deepEqual(await sizes(`${path}?q=${encodeURIComponent('EX-SIZE-١٥')}`), [[1, 55, true, '15 ml']])
    assert.deepEqual(await sizes(`${path}?q=${encodeURIComponent('EX-SIZE-٣٠')}`), [[1, 77, false, '30 ml']])
  }
  assert.deepEqual(await list('/api/products?q=EX-SIZE-30&in_stock=1'), [])
  app.db.exec("INSERT INTO product_variants (product_id, sku, name_ar, name_en, price, stock) VALUES (1, 'ex-size-30', '5 مل', '5 ml', 6, 2), (1, 'EX-12G', '3 مل', '3 ml', 6, 2)")
  assert.deepEqual(await sizes('/api/products?q=EX-SIZE-30'), [[1, 77, false, '30 ml']])
  // The code of a product wins over the same code of a size.
  hits = []
  assert.deepEqual(await list('/api/products?q=EX-12G'), [2])
  hits = []
  searches = 0
  assert.deepEqual(await list('/api/products?q=rosewod'), [])
  assert.equal(searches, 2)
})
