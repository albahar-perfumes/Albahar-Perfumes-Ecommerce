import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { Server } from 'node:http'
import { after, before, it } from 'node:test'
import express from 'express'
import { signToken } from '../../lib/token.js'
import { sessionMiddleware } from '../../middleware/session.js'
import adminBlog from '../../routes/admin/blog.js'
import blog from '../../routes/blog.js'
import { adminMenu } from '../../routes/menu.js'
import { shopPages } from '../../routes/shopPages.js'
import { createTestDb, seedTestUsers } from './helpers.js'

type Post = { id: number; slug: string; updated_at: string }
const article = { title_ar: 'دليل العود', body_ar: 'نص المقال', body_en: 'Article text' }
let origin: string
let headers: Record<string, string>
let server: Server
let db: ReturnType<typeof createTestDb>

before(async () => {
  db = createTestDb()
  await seedTestUsers(db)
  headers = { Authorization: `Bearer ${signToken(2, 'owner@test.com', 'owner', 1)}`, 'Content-Type': 'application/json' }
  const app = express()
  app.use(express.json(), sessionMiddleware)
  app.use('/api/admin', adminBlog, adminMenu)
  app.use('/api', blog)
  app.use(shopPages(() => '<div id="root"></div>', 'https://shop.test'))
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  origin = `http://127.0.0.1:${address.port}`
})
after(() => {
  server.close()
  db.close()
})

function create(title_en: string, published = true) {
  return fetch(`${origin}/api/admin/blog`, {
    method: 'POST', headers, body: JSON.stringify({ ...article, title_en, published }),
  })
}

async function save(title: string, published = true) {
  const response = await create(title, published)
  assert.equal(response.status, 201)
  const { data } = await response.json() as { data: Post }
  assert.ok(data.slug)
  return data
}

it('keeps Latin title slugs and rejects duplicates', async () => {
  const post = await save('Oud / Musk — 2027!')
  assert.equal(post.slug, 'oud-musk-2027')
  assert.equal((await create('Oud Musk 2027')).status, 400)
})

it('keeps a newly published article public until staff confirm deletion of that version', async () => {
  const draft = await save('Musk oils', false)
  const url = `${origin}/api/admin/blog/${draft.id}`
  const publicUrl = `${origin}/api/blog/${draft.slug}`
  const published = await fetch(url, {
    method: 'PUT', headers, body: JSON.stringify({ updated_at: draft.updated_at, published: 1, body_en: 'New guide' }),
  })
  assert.equal(published.status, 200)
  const { data } = await published.json() as { data: Post }
  const remove = (updated_at?: string) => fetch(url, { method: 'DELETE', headers, body: JSON.stringify({ updated_at }) })
  assert.equal((await remove(draft.updated_at)).status, 409)
  assert.equal((await remove()).status, 400)
  const article = await (await fetch(publicUrl)).json() as { data: { body_en: string } }
  assert.equal(article.data.body_en, 'New guide')
  assert.equal((await remove(data.updated_at)).status, 200)
  assert.equal((await fetch(publicUrl)).status, 404)
  assert.equal((await remove(data.updated_at)).status, 404)
})

it('links each Arabic or punctuation title to its own published article in both languages', async () => {
  const posts = [await save('دليل البخور'), await save('دليل المسك'), await save('...?')]
  const hidden = await save('...?', false)
  assert.equal(new Set([...posts, hidden].map(post => post.slug)).size, 4)

  const list = await (await fetch(`${origin}/api/blog`)).json() as { data: Post[] }
  const menu = await (await fetch(`${origin}/api/admin/menu`, { headers })).json() as { data: { pages: { url: string }[] } }
  for (const { id, slug } of posts) {
    const path = `/blog/${slug}`
    assert.equal(list.data.find(post => post.id === id)?.slug, slug)
    assert.ok(menu.data.pages.some(page => page.url === path))
    const detail = await (await fetch(`${origin}/api${path}`)).json() as { data: Post }
    assert.equal(detail.data.id, id)
    for (const lang of ['ar', 'en'] as const) {
      const page = await fetch(`${origin}${path}?lang=${lang}`)
      assert.equal(page.status, 200)
      assert.ok((await page.text()).includes(`<p dir="auto">${article[`body_${lang}`]}</p>`))
    }
  }
  assert.ok(!list.data.some(post => post.id === hidden.id))
  assert.ok(!menu.data.pages.some(page => page.url === `/blog/${hidden.slug}`))
  assert.equal((await fetch(`${origin}/api/blog/${hidden.slug}`)).status, 404)
  assert.equal((await fetch(`${origin}/blog/${hidden.slug}`)).status, 404)
})

it('retries a generated link already used by a draft', async t => {
  const uuid = crypto.randomUUID()
  const draft = await save(`Post ${uuid}`, false)
  t.mock.method(crypto, 'randomUUID', () => uuid, { times: 1 })
  const post = await save('عود')
  assert.equal(post.slug, `${draft.slug}-1`)
})
