import { Router } from 'express'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { getDb } from '../db/index.js'
import { auditStaff } from '../lib/audit.js'
import { permissionsFor, requireAuth, type AuthUser } from '../middleware/auth.js'
import { endLogin } from '../middleware/session.js'
import type { AccountRole } from '../lib/permissions.js'
import { signToken } from '../lib/token.js'
import { sendPasswordResetEmail } from '../lib/email.js'
import { comparePassword, hashPassword } from '../lib/passwordHash.js'
import { signupFormSchema, loginFormSchema, newPassword } from '../src/lib/schemas.js'

const router = Router()

const LOCKOUT_THRESHOLD = 5
const LOCKOUT_DURATION_MS = 15 * 60 * 1000

type SafeUser = {
  id: number
  email: string
  name_ar: string
  name_en: string
  role: AccountRole
  locale: string
  phone: string | null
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

type Credentials = { id: number; password_hash: string; locked_until: string | null }

/** Signing in and changing a password share one lockout. */
async function checkPassword({ id, password_hash, locked_until }: Credentials, password: string) {
  const db = getDb()
  if (locked_until) {
    if (locked_until > new Date().toISOString()) return 'locked'
    db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(id)
  }
  const correct = await comparePassword(password, password_hash)
  // Other attempts can lock the account while this one is checked.
  if (db.prepare('SELECT 1 FROM users WHERE id = ? AND locked_until > ?').get(id, new Date().toISOString())) return 'locked'
  if (correct) return 'correct'
  db.prepare(`UPDATE users SET failed_attempts = failed_attempts + 1,
    locked_until = CASE WHEN failed_attempts + 1 >= ? THEN ? END WHERE id = ?`)
    .run(LOCKOUT_THRESHOLD, new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString(), id)
  return 'wrong'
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

  const password_hash = await hashPassword(password)
  const result = db
    .prepare(
      'INSERT INTO users (email, password_hash, name_ar, name_en, phone, locale) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(email, password_hash, name_ar, name_en, phone || null, req.body.locale === 'en' ? 'en' : 'ar')

  const user = db
    .prepare('SELECT id, email, name_ar, name_en, role, locale, phone FROM users WHERE id = ?')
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
    | (SafeUser & Credentials & { session_version: number; failed_attempts: number })
    | undefined

  const result = user ? await checkPassword(user, password) : 'wrong'
  if (result === 'locked') {
    res.status(429).json({ ok: false, error: 'Account locked. Try again later.' })
    return
  }
  if (!user || result === 'wrong') {
    res.status(401).json({ ok: false, error: 'Invalid email or password' })
    return
  }

  db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(user.id)
  const { password_hash: _pw, failed_attempts: _fa, locked_until: _lu, ...safe } = user
  res.json({ ok: true, data: withToken(res, safe) })
})

router.post('/logout', (req, res) => {
  endLogin(req)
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

const passwordChange = z.strictObject({
  current_password: loginFormSchema.shape.password,
  password: newPassword,
})

// The owner's password cannot be changed through the reset email or the staff screen.
router.put('/password', requireAuth, async (req, res) => {
  const { id, email, role, session_version } = req.user!
  if (role !== 'owner') return res.status(403).json({ ok: false, error: 'Forbidden' })
  const parsed = passwordChange.safeParse(req.body)
  if (!parsed.success) return res.status(422).json({ ok: false, error: 'Choose a password with at least 8 characters and at most 72 bytes' })
  const db = getDb()
  const user = db.prepare('SELECT id, password_hash, locked_until FROM users WHERE id = ?').get(id) as Credentials
  const result = await checkPassword(user, parsed.data.current_password)
  if (result === 'locked') return res.status(429).json({ ok: false, error: 'Account locked. Try again later.' })
  // The app treats 401 as the end of the session.
  if (result === 'wrong') return res.status(400).json({ ok: false, error: 'Current password is wrong' })
  if (await comparePassword(parsed.data.password, user.password_hash)) return res.status(422).json({ ok: false, error: 'Choose a different password' })
  const hash = await hashPassword(parsed.data.password)
  const changed = db.transaction(() => {
    // Another change can end this session while the password is hashed.
    const { changes } = db.prepare(`UPDATE users SET password_hash = ?, session_version = session_version + 1, failed_attempts = 0, locked_until = NULL
      WHERE id = ? AND session_version = ?`).run(hash, id, session_version)
    if (changes) auditStaff(id, id, 'owner_change_password')
    return changes > 0
  })()
  if (!changed) return res.status(401).json({ ok: false, error: 'Unauthorized' })
  const token = signToken(id, email, role, session_version + 1)
  setTokenCookie(res, token)
  res.json({ ok: true, data: { token } })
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

export const usableResetLink = "t.used = 0 AND julianday(t.expires_at) > julianday('now')"

router.post('/reset-password', async (req, res) => {
  const { token, password } = req.body as { token?: string; password?: string }
  if (!token || !password) {
    res.status(400).json({ ok: false, error: 'Token and password are required' })
    return
  }
  const parsed = newPassword.safeParse(password)
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: parsed.error.issues[0].message })
    return
  }
  const db = getDb()
  const record = db.prepare(`SELECT t.id, t.user_id, u.role FROM password_reset_tokens t JOIN users u ON u.id = t.user_id
    WHERE t.token = ? AND ${usableResetLink} AND u.role != 'owner' AND u.disabled = 0`)
    .get(token) as { id: number; user_id: number; role: AccountRole } | undefined
  if (!record) {
    res.status(400).json({ ok: false, error: 'Invalid or expired token' })
    return
  }
  const hash = await hashPassword(parsed.data)
  const changed = db.transaction(() => {
    // The link can be used, or removed by a staff edit, while the password is hashed.
    const { changes } = db.prepare('UPDATE password_reset_tokens SET used = 1 WHERE id = ? AND used = 0').run(record.id)
    if (!changes) return false
    db.prepare('UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?').run(hash, record.user_id)
    if (record.role === 'staff') auditStaff(record.user_id, record.user_id, 'staff_reset_password')
    return true
  })()
  if (!changed) {
    res.status(400).json({ ok: false, error: 'Invalid or expired token' })
    return
  }
  res.json({ ok: true, data: { message: 'Password reset successful. You can now log in.' } })
})

export default router
