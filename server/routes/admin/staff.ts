import bcrypt from 'bcryptjs'
import { Router } from 'express'
import { z } from 'zod'
import { getDb } from '../../db/index.js'
import { auditStaff } from '../../lib/audit.js'
import { PERMISSIONS, type Permission } from '../../lib/permissions.js'
import { permissionsFor, requirePermission, type AuthUser } from '../../middleware/auth.js'
import { signupFormSchema } from '../../src/lib/schemas.js'

const router = Router()
const manage = requirePermission('manage_staff')
const fields = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email: signupFormSchema.shape.email,
  phone: z.string().regex(/^\+?\d{7,15}$/),
  permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length).transform(list => PERMISSIONS.filter(p => list.includes(p))),
})
const create = fields.extend({ password: signupFormSchema.shape.password })
const edit = create.extend({ disabled: z.boolean() }).partial()
const forbidden = { ok: false, error: 'Forbidden' }

function holdsAll(actor: AuthUser, permissions: readonly Permission[]) {
  return permissions.every(p => actor.permissions.includes(p))
}

async function hashForActiveManager(actor: AuthUser, password: string) {
  const hash = await bcrypt.hash(password, Number(process.env.BCRYPT_ROUNDS) || 10)
  // Disable and permission changes revoke the manager's session, even during hashing.
  const active = getDb().prepare('SELECT 1 FROM users WHERE id = ? AND session_version = ? AND disabled = 0').get(actor.id, actor.session_version)
  return active ? hash : null
}

function setPermissions(id: number, permissions: Permission[]) {
  const db = getDb()
  db.prepare('DELETE FROM staff_permissions WHERE user_id = ?').run(id)
  const grant = db.prepare('INSERT INTO staff_permissions (user_id, permission) VALUES (?, ?)')
  for (const permission of permissions) grant.run(id, permission)
}

router.get('/staff', manage, (_req, res) => {
  const staff = getDb().prepare(`SELECT id, name_en AS name, email, phone, disabled, role
    FROM users WHERE role = 'staff' ORDER BY name_en, id`).all() as {
      id: number; role: 'staff'; disabled: number
    }[]
  res.json({ ok: true, data: staff.map(row => ({ ...row, disabled: !!row.disabled, permissions: permissionsFor(row) })) })
})

router.post('/staff', manage, async (req, res) => {
  const parsed = create.safeParse(req.body)
  if (!parsed.success) return res.status(422).json({ ok: false, error: 'Invalid staff details' })
  const { name, email, phone, password, permissions } = parsed.data
  const db = getDb()
  const actor = req.user!
  if (!holdsAll(actor, permissions)) return res.status(403).json(forbidden)
  const hash = await hashForActiveManager(actor, password)
  if (!hash) return res.status(401).json({ ok: false, error: 'Unauthorized' })
  if (db.prepare('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE').get(email)) {
    return res.status(409).json({ ok: false, error: 'Email already registered' })
  }
  const id = db.transaction(() => {
    const result = db.prepare(`INSERT INTO users (role, name_en, name_ar, email, phone, password_hash)
      VALUES ('staff', ?, ?, ?, ?, ?)`).run(name, name, email, phone, hash)
    const id = Number(result.lastInsertRowid)
    setPermissions(id, permissions)
    auditStaff(actor.id, id, 'staff_create', { name, email, phone, permissions })
    return id
  })()
  res.status(201).json({ ok: true, data: { id } })
})

router.patch('/staff/:id', manage, async (req, res) => {
  const id = Number(req.params.id)
  const db = getDb()
  const actor = req.user!
  const target = db.prepare('SELECT id, role, email, disabled, session_version FROM users WHERE id = ?').get(id) as
    { id: number; role: 'staff' | 'owner' | 'customer'; email: string; disabled: number; session_version: number } | undefined
  if (!target || target.role === 'customer') return res.status(404).json({ ok: false, error: 'Staff member not found' })
  if (target.role === 'owner') return res.status(403).json(forbidden)
  const parsed = edit.safeParse(req.body)
  if (!parsed.success || !Object.keys(parsed.data).length) return res.status(422).json({ ok: false, error: 'Invalid staff details' })
  const current = permissionsFor(target)
  const { password, ...details } = parsed.data
  const { name, email, phone, disabled, permissions = current } = details
  const changesAccess = password !== undefined || email !== undefined || disabled !== undefined || details.permissions !== undefined
  if (actor.id === id || (changesAccess && !holdsAll(actor, [...current, ...permissions]))) {
    return res.status(403).json(forbidden)
  }
  const hash = password ? await hashForActiveManager(actor, password) : undefined
  if (hash === null) return res.status(401).json({ ok: false, error: 'Unauthorized' })
  if (hash && !db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'staff' AND session_version = ? AND disabled = ?").get(id, target.session_version, target.disabled)) {
    return res.status(403).json(forbidden)
  }
  const emailChanged = email !== undefined && email !== target.email
  if (emailChanged && db.prepare('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE AND id != ?').get(email, id)) {
    return res.status(409).json({ ok: false, error: 'Email already registered' })
  }
  const grantsChanged = PERMISSIONS.some(p => current.includes(p) !== permissions.includes(p))
  const revoke = !!hash || grantsChanged || emailChanged || (disabled === true && !target.disabled)
  db.transaction(() => {
    db.prepare(`UPDATE users SET name_en = coalesce(?, name_en), name_ar = coalesce(?, name_ar),
      email = coalesce(?, email), phone = coalesce(?, phone), disabled = ?, session_version = session_version + ?
      WHERE id = ? AND role = 'staff'`).run(name, name, email, phone, Number(disabled ?? target.disabled), Number(revoke), id)
    if (grantsChanged) setPermissions(id, [...permissions])
    if (hash) db.prepare('UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?').run(hash, id)
    if (revoke) db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(id)
    if (disabled) db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(id)
    auditStaff(actor.id, id, 'staff_update', { ...details, passwordChanged: hash ? true : undefined, previousPermissions: grantsChanged ? current : undefined })
  })()
  res.json({ ok: true, data: null })
})

export default router
