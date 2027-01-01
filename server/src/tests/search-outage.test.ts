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
  const elastic = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const body = Buffer.concat(chunks).toString(), path = req.url!.split('?')[0]
    calls.push(`${req.method} ${path}`)
    res.setHeader('x-elastic-product', 'Elasticsearch').setHeader('content-type', 'application/json')
    const answer = (status: number, data: object = {}) => { res.statusCode = status; res.end(req.method === 'HEAD' ? '' : JSON.stringify(data)) }
    if (!up) return answer(503)
    if (req.method === 'PUT' && path === '/products') { index = JSON.parse(body); return answer(200) }
    if (path === '/_bulk') {
      const lines = body.trim().split('\n').map(line => JSON.parse(line))
      for (let i = 0; i < lines.length; i += 2) names.set(lines[i].index._id, lines[i + 1].name_en)
      return answer(200, { errors: false, items: [] })
    }
    if (!index) return answer(404)
    if (path.endsWith('/_search')) return answer(200, { hits: { hits: [{ _source: { id: 2 } }] } })
    answer(200)
  }).listen(0, '127.0.0.1')
  await once(elastic, 'listening')
  process.env.ELASTICSEARCH_URL = `http://127.0.0.1:${(elastic.address() as AddressInfo).port}`
  const app = await createFullTestApp()
  t.after(() => { app.server.close(); app.db.close(); elastic.close(); elastic.closeAllConnections() })
  const { syncIndex } = await import('../../lib/elasticsearch.js')
  t.mock.method(console, 'warn', () => {})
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
})
