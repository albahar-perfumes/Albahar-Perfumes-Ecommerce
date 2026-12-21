import { it } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { createServer } from 'node:http'
import { createTestDb, seedBasicTestData, seedTestUsers } from './helpers.js'
import { signToken } from '../../lib/token.js'
import { sessionMiddleware } from '../../middleware/session.js'
import { wishlistSchema } from '../../db/wishlist.js'
import wishlist from '../../routes/wishlist.js'

it('merges guest products once into the signed-in account, ignores deleted products and isolates edits', async t => {
  const db = createTestDb()
  t.after(() => db.close())
  db.exec(wishlistSchema)
  seedBasicTestData(db)
  await seedTestUsers(db)
  const app = express()
  app.use(express.json(), sessionMiddleware)
  app.use('/api/wishlist', wishlist)
  const server = createServer(app)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.close() })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const url = `http://127.0.0.1:${address.port}/api/wishlist`
  const request = async (id: number, method = 'GET', path = '', body?: unknown) => {
    const token = signToken(id, 'shopper@test.com', 'customer', 1)
    const res = await fetch(url + path, { method, body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } })
    assert.equal(res.status, 200)
    return (await res.json() as { data: number[] }).data.sort()
  }
  assert.equal((await fetch(url)).status, 401)
  assert.deepEqual(await request(1, 'PUT', '/1'), [1])
  const merge = () => request(1, 'POST', '/merge', { product_ids: [1, 2, 2, 999], user_id: 2 })
  assert.deepEqual(await merge(), [1, 2])
  assert.deepEqual(await merge(), [1, 2])
  assert.deepEqual(await request(2), [])
  await request(2, 'PUT', '/1')
  assert.deepEqual(await request(1, 'DELETE', '/1'), [2])
  assert.deepEqual(await request(2), [1])
  db.exec('DELETE FROM products WHERE id=2')
  assert.deepEqual(await request(1), [])
})
