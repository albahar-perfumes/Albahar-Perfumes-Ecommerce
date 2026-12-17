import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { randomBytes } from 'node:crypto'
import { getDb } from '../db/index.js'
import { auditStaff } from '../lib/audit.js'
import { permissionsFor, requireAuth, type AuthUser } from '../middleware/auth.js'
import type { AccountRole } from '../lib/permissions.js'
import { signToken } from '../lib/token.js'
import { sendPasswordResetEmail } from '../lib/email.js'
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
  role: AccountRole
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

function withToken(res: import('express').Response, user: SafeUser & { session_version?: number }) {
  const token = signToken(user.id, user.email, user.role, user.session_version ?? 1)
  setTokenCookie(res, token)
  return {
    user: { ...user, permissions: permissionsFor(user) },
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
    .prepare('SELECT * FROM users WHERE email = ? AND disabled = 0')
    .get(email) as
    | (SafeUser & { password_hash: string; session_version: number; failed_attempts: number; locked_until: string | null })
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

function profile({ id, permissions }: AuthUser) {
  const user = getDb()
    .prepare('SELECT id, email, name_ar, name_en, role, locale, phone FROM users WHERE id = ?')
    .get(id) as SafeUser
  return { ...user, permissions }
}

router.get('/me', requireAuth, (req, res) => {
  res.json({ ok: true, data: profile(req.user!) })
})

router.put('/me', requireAuth, (req, res) => {
  if (req.user!.role === 'owner') return res.status(403).json({ ok: false, error: 'Forbidden' })
  const { name_ar, name_en, phone } = req.body
  if (name_ar !== undefined && (typeof name_ar !== 'string' || name_ar.length > 100)) {
    res.status(422).json({ ok: false, error: 'Arabic name must be a string (max 100 chars)' })
    return
  }
  if (name_en !== undefined && (typeof name_en !== 'string' || name_en.length > 100)) {
    res.status(422).json({ ok: false, error: 'English name must be a string (max 100 chars)' })
    return
  }
  if (phone !== undefined && phone !== '' && (typeof phone !== 'string' || phone.length > 30 || !/^\+?\d{6,15}$/.test(phone.replace(/[\s-]/g, '')))) {
    res.status(422).json({ ok: false, error: 'Invalid phone number format' })
    return
  }
  const db = getDb()
  const updates: string[] = []
  const values: unknown[] = []
  if (name_ar !== undefined) { updates.push('name_ar = ?'); values.push(name_ar) }
  if (name_en !== undefined) { updates.push('name_en = ?'); values.push(name_en) }
  if (phone !== undefined) { updates.push('phone = ?'); values.push(phone.replace(/[\s-]/g, '') || null) }
  if (updates.length === 0) {
    res.status(400).json({ ok: false, error: 'No fields to update' })
    return
  }
  values.push(req.user!.id)
  const actor = req.user!
  const result = db.transaction(() => {
    const result = db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...values)
    if (result.changes && actor.role === 'staff') auditStaff(actor.id, actor.id, 'staff_update', { name_ar, name_en, phone })
    return result
  })()
  if (!result.changes) {
    res.status(404).json({ ok: false, error: 'User not found' })
    return
  }
  res.json({ ok: true, data: profile(req.user!) })
})

router.post('/forgot-password', (req, res) => {
  const { email } = req.body as { email?: string }
  if (!email) {
    res.status(400).json({ ok: false, error: 'Email is required' })
    return
  }
  const db = getDb()
  const user = db.prepare("SELECT id, name_en FROM users WHERE email = ? AND role != 'owner' AND disabled = 0").get(email) as { id: number; name_en: string } | undefined
  if (!user) {
    res.json({ ok: true, data: { message: 'If that email exists, a reset link has been sent.' } })
    return
  }
  const token = randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString()
  db.prepare('INSERT INTO password_reset_tokens (user_id, token, expires_at) VALUES (?, ?, ?)').run(user.id, token, expiresAt)
  void sendPasswordResetEmail(email, token, user.name_en).then(sent => {
    if (!sent) console.error('Password reset email was not accepted for delivery', { userId: user.id })
  })
  res.json({ ok: true, data: { message: 'If that email exists, a reset link has been sent.' } })
})

router.post('/reset-password', (req, res) => {
  const { token, password } = req.body as { token?: string; password?: string }
  if (!token || !password) {
    res.status(400).json({ ok: false, error: 'Token and password are required' })
    return
  }
  if (password.length < 8) {
    res.status(400).json({ ok: false, error: 'Password must be at least 8 characters' })
    return
  }
  const db = getDb()
  const record = db.prepare(`SELECT t.id, t.user_id, u.role FROM password_reset_tokens t JOIN users u ON u.id = t.user_id
    WHERE t.token = ? AND t.used = 0 AND t.expires_at > datetime('now') AND u.role != 'owner' AND u.disabled = 0`)
    .get(token) as { id: number; user_id: number; role: AccountRole } | undefined
  if (!record) {
    res.status(400).json({ ok: false, error: 'Invalid or expired token' })
    return
  }
  const hash = bcrypt.hashSync(password, 10)
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?').run(hash, record.user_id)
    db.prepare('UPDATE password_reset_tokens SET used = 1 WHERE id = ?').run(record.id)
    if (record.role === 'staff') auditStaff(record.user_id, record.user_id, 'staff_reset_password')
  })()
  res.json({ ok: true, data: { message: 'Password reset successful. You can now log in.' } })
})

export default router
