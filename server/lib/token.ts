import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto'

let _secret: string | null = null

export function resetSecretForTesting() { _secret = null }

function getSecret(): string {
  if (!_secret) {
    _secret = process.env.TOKEN_SECRET || randomBytes(32).toString('hex')
    if (!process.env.TOKEN_SECRET) {
      console.warn('⚠️  TOKEN_SECRET not set. Using dev-only secret — tokens invalidated on restart. Set TOKEN_SECRET in .env before production.')
    }
  }
  return _secret
}

const TOKEN_EXPIRY_SECONDS = 7 * 24 * 3600

// The preview signature covers only this page, its revision and expiry. The caller
// must independently authenticate a staff session on every read.
export function signPagePreview(slug: string, revision: number, expires = Date.now() + 15 * 60_000) {
  const body = `${revision}.${expires}`
  const signature = createHmac('sha256', getSecret()).update(`page-preview:${slug}:${body}`).digest('base64url')
  return `${body}.${signature}`
}

export function validPagePreview(token: string, slug: string, revision: number) {
  const [rev, expiry] = token.split('.')
  if (Number(rev) !== revision || !Number.isSafeInteger(Number(expiry)) || Number(expiry) <= Date.now()) return false
  const expected = Buffer.from(signPagePreview(slug, revision, Number(expiry)))
  const actual = Buffer.from(token)
  return expected.length === actual.length && timingSafeEqual(actual, expected)
}

interface TokenPayload {
  id: number
  email: string
  role: string
  v: number
  iat: number
  exp: number
  /** Makes every login's token different, so one can end without the others. Older tokens have none. */
  jti?: string
}

export function signToken(id: number, email: string, role: string, sessionVersion: number): string {
  const iat = Math.floor(Date.now() / 1000)
  const exp = iat + TOKEN_EXPIRY_SECONDS
  const payload: TokenPayload = { id, email, role, v: sessionVersion, iat, exp, jti: randomBytes(12).toString('base64url') }
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = createHmac('sha256', getSecret()).update(encoded).digest('base64url')
  return `${encoded}.${sig}`
}

/** Names one login in ended_logins. It works for tokens without a jti too. */
export function tokenSignature(token: string) {
  return token.slice(token.indexOf('.') + 1)
}

export function verifyToken(token: string): TokenPayload | null {
  const dot = token.indexOf('.')
  if (dot === -1) {
    console.warn('verifyToken: malformed token (missing separator)')
    return null
  }
  const encoded = token.slice(0, dot)
  const sig = token.slice(dot + 1)
  const expected = createHmac('sha256', getSecret()).update(encoded).digest('base64url')
  const sigBuf = Buffer.from(sig)
  const expBuf = Buffer.from(expected)
  if (sigBuf.length !== expBuf.length) {
    console.warn('verifyToken: signature length mismatch')
    return null
  }
  const match = timingSafeEqual(sigBuf, expBuf)
  if (!match) {
    console.warn('verifyToken: signature mismatch (token signed with a different TOKEN_SECRET)')
    return null
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString()) as TokenPayload
    if (payload.exp < Math.floor(Date.now() / 1000)) {
      console.warn('verifyToken: token expired')
      return null
    }
    return payload
  } catch (e) {
    console.warn('verifyToken: payload parse failed', e)
    return null
  }
}
