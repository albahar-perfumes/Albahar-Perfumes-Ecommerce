import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import express from 'express'
import { createServer, request as httpRequest, type Server, type IncomingMessage } from 'node:http'
import { seoRedirects } from '../../middleware/seo.js'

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
  let server: Server
  let port: number

  before(async () => {
    const app = express()
    app.use(seoRedirects)
    app.use((_req, res) => res.json({ ok: true }))
    server = createServer(app)
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
    port = (server.address() as { port: number }).port
  })
  after(() => { server.close() })

  // [path, host header, expected status, expected Location]
  const cases: Array<[string, string | undefined, number, string | undefined]> = [
    ['/product/lemon?lang=en', undefined, 301, '/products/lemon?lang=en'],
    ['/products/test-oud/', undefined, 301, '/products/test-oud'],
    ['/product-category/incense/', undefined, 301, '/products'],
    ['/Admin/orders/?page=2', undefined, 301, '/admin/orders?page=2'],
    ['/administer', undefined, 200, undefined],
    ['/Shipping/?lang=en', undefined, 301, '/shipping?lang=en'],
    ['/Products/Test-Oud', undefined, 301, '/products/Test-Oud'],
    ['/prod%75cts/test%2Doud?lang=en', undefined, 301, '/products/test-oud?lang=en'],
    ['/c%61rt', undefined, 301, '/cart'],
    ['/products/%D8%B9%D9%88%D8%AF', undefined, 200, undefined],
    ['/products/%', undefined, 200, undefined],
    ['/index.html?lang=en', undefined, 301, '/?lang=en'],
    ['/Index%2ehtml?lang=en', undefined, 301, '/?lang=en'],
    ['/%2Findex.html?lang=en', undefined, 301, '/?lang=en'],
    ['/%2E%2Findex.html', undefined, 301, '/'],
    ['/assets/..%2findex.html', undefined, 301, '/'],
    ['/blog/index.html', undefined, 200, undefined],
    ['//other.test/', undefined, 301, '/other.test'],
    ['/products/test-oud', 'www.albaharperfumes.com', 301, 'https://albaharperfumes.com/products/test-oud'],
    ['/', undefined, 200, undefined],
    ['/api/health/', undefined, 200, undefined],
    ['/wp-login.php', undefined, 404, undefined],
    ['/products/trat-copy.json', undefined, 404, undefined],
    ['/p/trat-copy.json', undefined, 200, undefined],
  ]

  for (const [path, host, status, location] of cases) {
    it(`${host ?? ''}${path} -> ${status} ${location ?? ''}`, async () => {
      const res = await rawRequest(port, path, host ? { host } : {})
      assert.strictEqual(res.status, status)
      assert.strictEqual(res.location, location)
    })
  }
})
