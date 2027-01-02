import assert from 'node:assert/strict'
import { once } from 'node:events'
import { it } from 'node:test'
import express from 'express'
import blog from '../../routes/blog.js'
import { shopPages } from '../../routes/shopPages.js'
import { createTestDb } from './helpers.js'

it('lists published posts with a localized excerpt or the first 200 characters of the body', async t => {
  const db = createTestDb()
  t.after(() => db.close())
  const insert = db.prepare(`INSERT INTO blog_posts (slug, title_ar, title_en, body_ar, body_en, excerpt_ar, excerpt_en, published)
    VALUES (?, 'عطر', 'Perfume', ?, ?, ?, ?, ?)`)
  const ar = 'الورد'.repeat(40), en = 'Rose'.repeat(50)
  insert.run('rose', ar + 'tail', 'Unused', null, 'Rose oil', 1)
  insert.run('musk', 'غير مستخدم', en + 'tail', 'مسك أبيض', '', 1)
  insert.run('draft', 'مسودة', 'Draft', null, null, 0)

  const pages = shopPages(() => '<div id="root"></div>', 'https://shop.test')
  const server = express().use('/api', blog).use(pages).listen(0, '127.0.0.1')
  t.after(() => { server.close() })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const site = `http://127.0.0.1:${address.port}`
  const { data } = await (await fetch(`${site}/api/blog`)).json() as { data: Record<string, unknown>[] }
  assert.deepEqual(Object.fromEntries(data.map(post => [post.slug, [post.excerpt_ar, post.excerpt_en]])), {
    rose: [ar, 'Rose oil'], musk: ['مسك أبيض', en],
  })
  assert.ok(data.every(post => !('body_ar' in post || 'body_en' in post)))
  for (const [lang, rose, musk] of [['ar', ar, 'مسك أبيض'], ['en', 'Rose oil', en]]) {
    const html = await (await fetch(`${site}/blog?lang=${lang}`)).text()
    assert.ok(html.includes(`>${rose}</p>`) && html.includes(`>${musk}</p>`), lang)
    assert.ok(!html.includes('/blog/draft'))
  }
})
