import { describe, it, before } from 'node:test'
import assert from 'node:assert'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

let db: Database.Database

before(() => {
  db = new Database(':memory:')
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  const schema = readFileSync(resolve(__dirname, '..', '..', 'db', 'schema.sql'), 'utf-8')
  db.exec(schema)
  db.exec(`CREATE TABLE IF NOT EXISTS _migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  db.prepare('INSERT OR IGNORE INTO _migrations (name) VALUES (?)').run('2025-01-01-add-failed-attempts')
  db.prepare('INSERT OR IGNORE INTO _migrations (name) VALUES (?)').run('2025-01-02-add-upi-columns')
  db.prepare('INSERT OR IGNORE INTO _migrations (name) VALUES (?)').run('2025-01-03-add-upi-tracking')
  db.exec('ALTER TABLE users ADD COLUMN is_wholesale INTEGER NOT NULL DEFAULT 0')
})

describe('JWT Token', () => {
  let signToken: (id: number, email: string, role: string, sessionVersion: number) => string
  let verifyToken: (token: string) => ReturnType<typeof import('../../lib/token.js').verifyToken>

  before(async () => {
    process.env.TOKEN_SECRET = 'test-secret-32-bytes-xxxxxxxxxxxxxx'
    const mod = await import('../../lib/token.js')
    signToken = mod.signToken
    verifyToken = mod.verifyToken
  })

  it('signs and verifies a valid token', () => {
    const token = signToken(1, 'test@test.com', 'customer', 1)
    const payload = verifyToken(token)
    assert.ok(payload, 'verifyToken should return payload for valid token')
    assert.strictEqual(payload!.id, 1)
    assert.strictEqual(payload!.email, 'test@test.com')
    assert.strictEqual(payload!.role, 'customer')
    assert.ok(typeof payload!.iat === 'number', 'iat should be a timestamp')
    assert.ok(typeof payload!.exp === 'number', 'exp should be a timestamp')
    assert.ok(payload!.exp > payload!.iat, 'exp should be after iat')
  })

  it('rejects an expired token', async () => {
    const now = Math.floor(Date.now() / 1000)
    const iat = now - 100
    const exp = now - 1
    const payload = JSON.stringify({ id: 1, email: 'x@x.com', role: 'customer', iat, exp })
    const { createHmac } = await import('node:crypto')
    const secret = process.env.TOKEN_SECRET || 'dev-secret'
    const encoded = Buffer.from(payload).toString('base64url')
    const sig = createHmac('sha256', secret).update(encoded).digest('base64url')
    const token = `${encoded}.${sig}`
    const result = verifyToken(token)
    assert.strictEqual(result, null, 'expired token should return null')
  })

  it('rejects a tampered token (wrong signature)', async () => {
    const token = signToken(1, 'test@test.com', 'customer', 1)
    const dot = token.lastIndexOf('.')
    const base = token.slice(0, dot)
    const fakeToken = `${base}.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`
    const result = verifyToken(fakeToken)
    assert.strictEqual(result, null, 'tampered token should return null')
  })

  it('rejects a malformed token (no dot)', () => {
    const result = verifyToken('not-a-valid-token-at-all')
    assert.strictEqual(result, null, 'malformed token should return null')
  })

  it('accepts a legacy token without the v field (backward compat)', async () => {
    const now = Math.floor(Date.now() / 1000)
    const iat = now - 10
    const exp = now + 3600
    const payload = JSON.stringify({ id: 1, email: 'x@x.com', role: 'admin', iat, exp })
    const { createHmac } = await import('node:crypto')
    const secret = process.env.TOKEN_SECRET || 'dev-secret'
    const encoded = Buffer.from(payload).toString('base64url')
    const sig = createHmac('sha256', secret).update(encoded).digest('base64url')
    const token = `${encoded}.${sig}`
    const result = verifyToken(token)
    assert.ok(result, 'legacy token should still verify')
    assert.strictEqual(result!.v, undefined, 'legacy token has no v field (session.ts defaults to 1)')
  })
})

describe('requireAdmin middleware', () => {
  let requireAdmin: (req: any, res: any, next: any) => void

  before(async () => {
    const mod = await import('../../middleware/auth.js')
    requireAdmin = mod.requireAdmin
  })

  it('returns 401 when no user is present', () => {
    let statusCode = 0
    let body: any = null
    const req = {} as any
    const res = { status: (s: number) => { statusCode = s; return { json: (b: any) => { body = b } } } } as any
    const next = () => { throw new Error('next should not be called') }
    requireAdmin(req, res, next)
    assert.strictEqual(statusCode, 401)
    assert.strictEqual(body.ok, false)
    assert.strictEqual(body.error, 'Unauthorized')
  })

  it('returns 403 for a customer role', () => {
    let statusCode = 0
    let body: any = null
    const req = { user: { id: 1, email: 'c@c.com', role: 'customer' } } as any
    const res = { status: (s: number) => { statusCode = s; return { json: (b: any) => { body = b } } } } as any
    const next = () => { throw new Error('next should not be called') }
    requireAdmin(req, res, next)
    assert.strictEqual(statusCode, 403)
    assert.strictEqual(body.ok, false)
    assert.strictEqual(body.error, 'Forbidden')
  })

  it('calls next for an admin role', () => {
    let called = false
    const req = { user: { id: 1, email: 'a@a.com', role: 'admin' } } as any
    const res = {} as any
    requireAdmin(req, res, () => { called = true })
    assert.ok(called, 'next should be called for admin')
  })
})

describe('requireAuth middleware', () => {
  let requireAuth: (req: any, res: any, next: any) => void

  before(async () => {
    const mod = await import('../../middleware/auth.js')
    requireAuth = mod.requireAuth
  })

  it('returns 401 when no user is present', () => {
    let statusCode = 0
    let body: any = null
    const req = {} as any
    const res = { status: (s: number) => { statusCode = s; return { json: (b: any) => { body = b } } } } as any
    const next = () => { throw new Error('next should not be called') }
    requireAuth(req, res, next)
    assert.strictEqual(statusCode, 401)
    assert.strictEqual(body.ok, false)
    assert.strictEqual(body.error, 'Unauthorized')
  })

  it('calls next when user is present', () => {
    let called = false
    const req = { user: { id: 1, email: 'u@u.com', role: 'customer' } } as any
    const res = {} as any
    requireAuth(req, res, () => { called = true })
    assert.ok(called, 'next should be called when user exists')
  })
})
