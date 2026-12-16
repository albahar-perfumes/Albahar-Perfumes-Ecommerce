import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import { mkdtempSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'
import express from 'express'
import sharp from 'sharp'
import { createTestDb } from './helpers.js'

// Admin Instagram uploads must land in INSTAGRAM_DIR (data/instagram in
// production, a mounted volume), not inside the container, or a rebuild loses them.
describe('admin Instagram image storage', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ig-'))
  const originalFetch = globalThis.fetch
  let server: Server
  let port: number

  before(async () => {
    process.env.INSTAGRAM_DIR = dir
    createTestDb()
    const jpeg = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } }).jpeg().toBuffer()
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('instagram.com/p/') && url.includes('/media/')) return new Response(new Uint8Array(jpeg))
      if (url.includes('instagram.com/p/')) return new Response('<html></html>')
      return originalFetch(input, init)
    }
    const { default: routes } = await import('../../routes/admin/instagram.js')
    const app = express()
    app.use(express.json())
    app.use('/api/admin', routes)
    server = createServer(app)
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
    port = (server.address() as { port: number }).port
  })

  after(() => {
    globalThis.fetch = originalFetch
    server.close()
    rmSync(dir, { recursive: true, force: true })
    delete process.env.INSTAGRAM_DIR
  })

  it('saves the downloaded image under INSTAGRAM_DIR', async () => {
    const res = await originalFetch(`http://127.0.0.1:${port}/api/admin/instagram/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: ['https://www.instagram.com/p/TESTPOST1/'] }),
    })
    const json = await res.json() as { data: { posts: Array<{ thumbnail_url: string }> } }
    assert.strictEqual(json.data.posts[0].thumbnail_url, '/instagram/TESTPOST1.jpg')
    assert.ok(existsSync(join(dir, 'TESTPOST1.jpg')))
  })
})
