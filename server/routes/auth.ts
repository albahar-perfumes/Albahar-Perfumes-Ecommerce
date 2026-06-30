import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { getDb } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'
import { signToken } from '../lib/token.js'
import { signupFormSchema, loginFormSchema } from '../src/lib/schemas.js'

const router = Router()

const LOCKOUT_THRESHOLD = 5
const LOCKOUT_DURATION_MS = 15 * 60 * 1000
const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS) || 10

type SafeUser = {
  id: number
  email: string
  name_ar: string
  name_en: string
  role: string
  locale: string
}

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  maxAge: 7 * 24 * 3600 * 1000,
  path: '/',
}

function setTokenCookie(res: import('express').Response, token: string) {
  res.cookie('token', token, COOKIE_OPTIONS)
}

function withToken(res: import('express').Response, user: SafeUser) {
  const token = signToken(user.id, user.email, user.role)
  setTokenCookie(res, token)
  return {
    user,
    token,
  }
}

router.post('/signup', async (req, res) => {
  const parsed = signupFormSchema.safeParse(req.body)
  if (!parsed.success) {
    const first = parsed.error.issues?.[0]
    res.status(422).json({ ok: false, error: first?.message || 'Invalid input' })
    return
  }

  const { email, password, name_ar, name_en, phone } = parsed.data

  const db = getDb()
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email)
  if (existing) {
    res.status(409).json({ ok: false, error: 'Email already registered' })
    return
  }

  const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS)
  const result = db
    .prepare(
      'INSERT INTO users (email, password_hash, name_ar, name_en, phone, locale) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(email, password_hash, name_ar, name_en, phone || null, req.body.locale === 'en' ? 'en' : 'ar')

  const user = db
    .prepare('SELECT id, email, name_ar, name_en, role, locale FROM users WHERE id = ?')
    .get(result.lastInsertRowid) as SafeUser

  res.status(201).json({ ok: true, data: withToken(res, user) })
})

router.post('/login', async (req, res) => {
  const parsed = loginFormSchema.safeParse(req.body)
  if (!parsed.success) {
    const first = parsed.error.issues?.[0]
    res.status(422).json({ ok: false, error: first?.message || 'Invalid input' })
    return
  }

  const { email, password } = parsed.data

  const db = getDb()
  const user = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email) as
    | { id: number; email: string; password_hash: string; name_ar: string; name_en: string; role: string; locale: string; failed_attempts: number; locked_until: string | null }
    | undefined

  if (user) {
    const now = new Date().toISOString()
    if (user.locked_until && user.locked_until > now) {
      res.status(429).json({ ok: false, error: 'Account locked. Try again later.' })
      return
    }
    if (user.locked_until && user.locked_until <= now) {
      db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(user.id)
      user.failed_attempts = 0
      user.locked_until = null
    }
  }

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    if (user) {
      const attempts = user.failed_attempts + 1
      if (attempts >= LOCKOUT_THRESHOLD) {
        const lockedUntil = new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString()
        db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(attempts, lockedUntil, user.id)
      } else {
        db.prepare('UPDATE users SET failed_attempts = ? WHERE id = ?').run(attempts, user.id)
      }
    }
    res.status(401).json({ ok: false, error: 'Invalid email or password' })
    return
  }

  db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(user.id)
  const { password_hash: _pw, failed_attempts: _fa, locked_until: _lu, ...safe } = user
  res.json({ ok: true, data: withToken(res, safe) })
})

router.post('/logout', (_req, res) => {
  res.clearCookie('token', { path: '/' })
  res.json({ ok: true, data: null })
})

router.get('/me', requireAuth, (req, res) => {
  const db = getDb()
  const user = db
    .prepare('SELECT id, email, name_ar, name_en, role, locale FROM users WHERE id = ?')
    .get(req.user!.id)
  res.json({ ok: true, data: user })
})

export default router
