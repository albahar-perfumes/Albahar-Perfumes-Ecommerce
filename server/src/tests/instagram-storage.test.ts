import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { createFullTestApp, type TestApp } from './helpers.js'

// Admin Instagram uploads must land in INSTAGRAM_DIR (data/instagram in
// production, a mounted volume), not inside the container, or a rebuild loses them.
describe('admin Instagram image storage', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ig-'))
  const originalFetch = globalThis.fetch
  const path = '/api/admin/instagram/posts'
  const cdn = 'https://cdn.test/image.jpg?size=l&sig=ok'
  let app: TestApp
  let headers: { Authorization: string }
  let jpeg: Uint8Array<ArrayBuffer>
  let download: (url: string) => Response

  function healthy(url: string) {
    return url.includes('/media/') ? new Response(jpeg)
      : new Response('<meta property="og:description" content="1 like: &quot;Oud&quot;">')
  }

  async function saveUrls(...urls: string[]) {
    const res = await app.fetch(path, { method: 'POST', headers, body: JSON.stringify({ urls }) })
    assert.strictEqual(res.status, 200)
    type Post = { id: number; post_url: string; thumbnail_url: string | null; caption: string | null }
    const { data } = await res.json() as { data: { posts: Post[]; errors?: string[] } }
    return data
  }

  async function save(id: string) {
    const url = `https://www.instagram.com/p/${id}/`
    const data = await saveUrls(url)
    const post = data.posts.find(p => p.post_url === url)
    assert.ok(post)
    return { post, errors: data.errors }
  }

  before(async () => {
    process.env.INSTAGRAM_DIR = dir
    app = await createFullTestApp()
    const { token } = await app.loginAs('staff', ['manage_pages_and_content'])
    headers = { Authorization: `Bearer ${token}` }
    const fetch = globalThis.fetch
    jpeg = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } }).jpeg().toBuffer())
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      return url.startsWith(`http://localhost:${app.port}/`) ? fetch(input, init) : download(url)
    }
  })

  after(() => {
    globalThis.fetch = originalFetch
    app.server.close()
    rmSync(dir, { recursive: true, force: true })
    delete process.env.INSTAGRAM_DIR
  })

  it('adds each case-sensitive post code once, keeping the first link in either order', async () => {
    download = healthy
    const plain = 'https://www.instagram.com/p/EEE/'
    const other = 'https://www.instagram.com/p/Eee/'
    const tracked = `${other}?igsh=abc`
    const { posts } = await saveUrls(plain, `${plain}?igsh=abc`, tracked, other)
    assert.deepStrictEqual(posts.map(p => p.post_url), [tracked, plain])
    assert.ok(posts.every(p => p.thumbnail_url))
  })

  it('keeps a saved share link and its thumbnail when the plain link is submitted later', async () => {
    download = healthy
    const plain = 'https://www.instagram.com/p/Saved/'
    const saved = await saveUrls(`${plain}?igsh=abc`)
    const bytes = readFileSync(join(dir, 'Saved.jpg'))
    download = () => new Response(null, { status: 429 })
    assert.deepStrictEqual(await saveUrls(plain), saved)
    assert.deepStrictEqual(readFileSync(join(dir, 'Saved.jpg')), bytes)
  })

  it('keeps the saved photo and caption when a refresh is rate limited', async () => {
    download = healthy
    const { post } = await save('REFRESH')
    assert.strictEqual(post.thumbnail_url, '/instagram/REFRESH.jpg')
    assert.strictEqual(post.caption, 'Oud')
    const file = join(dir, 'REFRESH.jpg')
    const bytes = readFileSync(file)
    download = () => new Response(null, { status: 429 })
    const result = await save('REFRESH')
    assert.deepStrictEqual(result.post, post)
    assert.deepStrictEqual(readFileSync(file), bytes)
    assert.ok(result.errors?.[0].includes(post.post_url))
  })

  it('keeps a downloaded photo and any previous caption on a caption timeout', async () => {
    download = healthy
    await save('OLD')
    download = url => {
      if (url.includes('/media/')) return new Response(jpeg)
      throw new DOMException('timeout', 'TimeoutError')
    }
    const { post, errors } = await save('NEW')
    assert.strictEqual(post.thumbnail_url, '/instagram/NEW.jpg')
    assert.ok(readFileSync(join(dir, 'NEW.jpg')).length)
    assert.ok(errors?.[0].includes(post.post_url))
    assert.strictEqual((await save('OLD')).post.caption, 'Oud')
  })

  it('decodes the page image URL and only saves a local download', async () => {
    let available = true
    download = url => {
      if (url === cdn && available) return new Response(jpeg)
      if (url.endsWith('/FALLBACK/')) return new Response(`<meta property="og:image" content="${cdn.replace('&', '&amp;')}">`)
      return new Response(null, { status: 403 })
    }
    const { post, errors } = await save('FALLBACK')
    assert.strictEqual(post.thumbnail_url, '/instagram/FALLBACK.jpg')
    assert.ok(readFileSync(join(dir, 'FALLBACK.jpg')).length)
    assert.strictEqual(errors, undefined)
    available = false
    const failed = await save('FALLBACK')
    assert.deepStrictEqual(failed.post, post)
    assert.ok(failed.errors?.[0].includes(post.post_url))
  })

  it('rejects a failed replacement and allows explicit removal and retry', async () => {
    download = healthy
    const { post } = await save('MANUAL')
    const patch = (thumbnail_url: string | null) => app.fetch(`${path}/${post.id}`, {
      method: 'PATCH', headers, body: JSON.stringify({ thumbnail_url }),
    })
    download = () => new Response(null, { status: 403 })
    const failed = await patch(cdn)
    assert.ok(!failed.ok)
    assert.ok((await failed.json() as { error: string }).error)
    const current = () => app.db.prepare('SELECT thumbnail_url FROM instagram_posts WHERE id = ?').pluck().get(post.id)
    assert.strictEqual(current(), post.thumbnail_url)
    assert.ok((await patch(null)).ok)
    assert.strictEqual(current(), null)
    download = () => new Response(jpeg)
    assert.ok((await patch(cdn)).ok)
    assert.match(String(current()), /^\/instagram\/MANUAL.*\.jpg$/)
  })
})
