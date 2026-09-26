import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import express from 'express'
import { createServer, request as httpRequest, type Server, type IncomingMessage } from 'node:http'
import { seoRedirects } from '../../middleware/seo.js'

function buildApp() {
  const app = express()
  app.use(seoRedirects)
  app.get('/products/test-oud', (_req, res) => res.json({ ok: true }))
  app.get('/products', (_req, res) => res.json({ ok: true }))
  app.get('/api/health', (_req, res) => res.json({ ok: true }))
  app.use((_req, res) => res.json({ ok: true, fallback: true }))
  return app
}

function rawRequest(port: number, path: string, headers: Record<string, string> = {}): Promise<{ status: number; location: string | undefined }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, headers }, (res: IncomingMessage) => {
      res.resume()
      res.on('end', () => resolve({ status: res.statusCode ?? 0, location: res.headers.location }))
    })
    req.on('error', reject)
    req.end()
  })
}

describe('seoRedirects middleware', () => {
  let app: ReturnType<typeof buildApp>
  let server: Server
  let port: number

  before(async () => {
    app = buildApp()
    server = createServer(app)
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
    const addr = server.address()
    port = typeof addr === 'object' && addr ? addr.port : 0
  })

  after(() => { server.close() })

  it('redirects legacy /product/ to /products/', async () => {
    const res = await rawRequest(port, '/product/lemon')
    assert.strictEqual(res.status, 301)
    assert.strictEqual(res.location, '/products/lemon')
  })

  it('redirects legacy /product/ with trailing slash', async () => {
    const res = await rawRequest(port, '/product/bo-rai/')
    assert.strictEqual(res.status, 301)
    assert.strictEqual(res.location, '/products/bo-rai')
  })

  it('strips trailing slashes from current routes', async () => {
    const res = await rawRequest(port, '/products/test-oud/')
    assert.strictEqual(res.status, 301)
    assert.strictEqual(res.location, '/products/test-oud')
  })

  it('preserves the query string when redirecting', async () => {
    const res = await rawRequest(port, '/product/lemon?lang=en')
    assert.strictEqual(res.status, 301)
    assert.strictEqual(res.location, '/products/lemon?lang=en')
  })

  it('redirects legacy /product-category/ to the catalog', async () => {
    const res = await rawRequest(port, '/product-category/incense/')
    assert.strictEqual(res.status, 301)
    assert.strictEqual(res.location, '/products')
  })

  it('does not redirect the root path', async () => {
    const res = await rawRequest(port, '/')
    assert.strictEqual(res.status, 200)
    assert.strictEqual(res.location, undefined)
  })

  it('returns 404 for wp-login.php', async () => {
    const res = await rawRequest(port, '/wp-login.php')
    assert.strictEqual(res.status, 404)
  })

  it('returns 404 for legacy .oembed endpoints', async () => {
    const res = await rawRequest(port, '/products/burmi-oud-oil-kuwait-albahar-perfumes.oembed')
    assert.strictEqual(res.status, 404)
  })

  it('returns 404 for legacy .json product endpoints', async () => {
    const res = await rawRequest(port, '/products/trat-copy.json')
    assert.strictEqual(res.status, 404)
  })

  it('lets API routes through untouched', async () => {
    const res = await rawRequest(port, '/api/health/')
    assert.strictEqual(res.status, 200)
  })

  it('redirects www host to the apex domain', async () => {
    const res = await rawRequest(port, '/products/test-oud', { host: 'www.albaharperfumes.com' })
    assert.strictEqual(res.status, 301)
    assert.strictEqual(res.location, 'https://albaharperfumes.com/products/test-oud')
  })

  it('redirects www host preserving the query string', async () => {
    const res = await rawRequest(port, '/?lang=en', { host: 'www.albaharperfumes.com' })
    assert.strictEqual(res.status, 301)
    assert.strictEqual(res.location, 'https://albaharperfumes.com/?lang=en')
  })
})
