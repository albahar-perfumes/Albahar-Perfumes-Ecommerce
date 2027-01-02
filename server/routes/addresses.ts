import { Router, type Request } from 'express'
import { getDb } from '../db/index.js'
import { requireAuth } from '../middleware/auth.js'
import { addForeignAddress, foreignAddress } from '../lib/international.js'
import { namesAnotherCountry } from '../lib/kuwaitAddressData.js'

const router = Router()

router.get('/', requireAuth, (req, res) => {
  const db = getDb()
  const addresses = db.prepare(
    'SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC'
  ).all(req.user!.id)
  res.json({ ok: true, data: addresses })
})

router.post('/', requireAuth, (req, res) => {
  const db = getDb()
  const { label, street, city, area, block, building, floor, apartment, is_default, latitude, longitude } = req.body
  if (namesAnotherCountry(req.body)) {
    const parsed = foreignAddress.safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ ok: false, error: 'INVALID_ADDRESS' })
    const id = db.transaction(() => {
      if (is_default) db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(req.user!.id)
      return addForeignAddress(db, req.user!.id, parsed.data, !!is_default)
    })()
    return void res.status(201).json({ ok: true, data: db.prepare('SELECT * FROM addresses WHERE id = ?').get(id) })
  }
  if (!street || !city || !area || !block) {
    res.status(400).json({ ok: false, error: 'street, city, area and block are required' })
    return
  }
  if (street.length > 255 || city.length > 100 || (label && label.length > 100) || (area && area.length > 100) || (block && block.length > 100) || (building && building.length > 100)) {
    res.status(400).json({ ok: false, error: 'Field too long. Max: street 255, city 100, label 100, area 100, block 100, building 100' })
    return
  }
  const hasCoords = typeof latitude === 'number' && typeof longitude === 'number'
  const txn = db.transaction(() => {
    if (is_default) {
      db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(req.user!.id)
    }
    const result = db.prepare(
      'INSERT INTO addresses (user_id, label, street, city, area, block, building, floor, apartment, latitude, longitude, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(req.user!.id, label || null, street, city, area || null, block || null, building || null, floor || null, apartment || null, hasCoords ? latitude : null, hasCoords ? longitude : null, is_default ? 1 : 0)
    return db.prepare('SELECT * FROM addresses WHERE id = ?').get(result.lastInsertRowid)
  })
  const address = txn()
  res.status(201).json({ ok: true, data: address })
})

// A recipient, a map pin and the address lines describe one destination. Only the label and default are independent.
const destination = ['recipient', 'street', 'city', 'region', 'postal_code', 'area', 'block', 'building', 'floor', 'apartment', 'latitude', 'longitude']

function updateAddress(req: Request) {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user!.id) as Record<string, unknown> | undefined
  if (!existing) return { status: 404, error: 'Address not found' }
  const shown = req.body.expected_address
  if (shown !== undefined) {
    const changed = (key: string) => (shown?.[key] ?? '') !== (existing[key] ?? '')
    const checkDestination = req.body.is_default || destination.some(key => key in req.body)
    if (shown?.id !== existing.id || ('label' in req.body && changed('label')) ||
        (checkDestination && destination.some(changed))) {
      return { status: 409, error: 'ADDRESS_CHANGED' }
    }
  }
  const { label, street, city, area, block, building, floor, apartment, is_default, latitude, longitude } = req.body
  if (existing.country !== 'KW' || namesAnotherCountry(req.body)) {
    // An address keeps its country, because the two forms share almost no fields.
    const parsed = foreignAddress.safeParse({ ...existing, ...req.body })
    if (!parsed.success || parsed.data.country !== existing.country) return { status: 400, error: 'INVALID_ADDRESS' }
    const a = parsed.data
    if (is_default) db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(req.user!.id)
    db.prepare('UPDATE addresses SET label=?, recipient=?, street=?, city=?, region=?, postal_code=?, is_default=? WHERE id=?')
      .run(a.label, a.recipient, a.street, a.city, a.region, a.postal_code, is_default === undefined ? existing.is_default : Number(!!is_default), existing.id)
  } else {
    if ((street && street.length > 255) || (city && city.length > 100) || (label && label.length > 100) || (area && area.length > 100) || (block && block.length > 100) || (building && building.length > 100)) {
      return { status: 400, error: 'Field too long. Max: street 255, city 100, label 100, area 100, block 100, building 100' }
    }
    const hasCoords = typeof latitude === 'number' && typeof longitude === 'number'
    if (is_default) {
      db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(req.user!.id)
    }
    const newIsDefault = is_default !== undefined ? (is_default ? 1 : 0) : existing.is_default
    const moved = ['city', 'street', 'area', 'block', 'building'].some(key =>
      req.body[key] != null && req.body[key] !== (existing[key] ?? ''))
    db.prepare(
      'UPDATE addresses SET label = ?, street = ?, city = ?, area = ?, block = ?, building = ?, floor = ?, apartment = ?, latitude = ?, longitude = ?, is_default = ? WHERE id = ? AND user_id = ?'
    ).run(
      label ?? existing.label,
      street ?? existing.street,
      city ?? existing.city,
      area ?? existing.area,
      block ?? existing.block,
      building ?? existing.building,
      floor ?? existing.floor,
      apartment ?? existing.apartment,
      hasCoords ? latitude : moved ? null : existing.latitude,
      hasCoords ? longitude : moved ? null : existing.longitude,
      newIsDefault,
      Number(req.params.id),
      req.user!.id,
    )
  }
  return { data: db.prepare('SELECT * FROM addresses WHERE id = ?').get(existing.id) }
}

router.put('/:id', requireAuth, (req, res) => {
  const result = getDb().transaction(updateAddress).immediate(req)
  if (result.status) res.status(result.status).json({ ok: false, error: result.error })
  else res.json({ ok: true, data: result.data })
})

router.delete('/:id', requireAuth, (req, res) => {
  const db = getDb()
  const id = Number(req.params.id), userId = req.user!.id
  const shown = req.body?.expected_address
  try {
    const conflict = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(id, userId) as Record<string, unknown> | undefined
      if (!existing) return { status: 404, error: 'Address not found' }
      if (shown !== undefined && (shown?.id !== existing.id || destination.some(key => (shown[key] ?? '') !== (existing[key] ?? '')))) {
        return { status: 409, error: 'ADDRESS_CHANGED' }
      }
      db.prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?').run(id, userId)
    }).immediate()
    if (conflict) res.status(conflict.status).json({ ok: false, error: conflict.error })
    else res.json({ ok: true, data: null })
  } catch (e: unknown) {
    if (e && typeof e === 'object' && 'code' in e && (e as Record<string, unknown>).code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      res.status(409).json({ ok: false, error: 'Cannot delete address linked to existing orders' })
      return
    }
    throw e
  }
})

export default router
