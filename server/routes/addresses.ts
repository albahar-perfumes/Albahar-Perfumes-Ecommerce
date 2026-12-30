import { Router } from 'express'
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

router.put('/:id', requireAuth, (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user!.id) as Record<string, unknown> | undefined
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Address not found' })
    return
  }
  const { label, street, city, area, block, building, floor, apartment, is_default, latitude, longitude } = req.body
  if (existing.country !== 'KW' || namesAnotherCountry(req.body)) {
    // An address keeps its country, because the two forms share almost no fields.
    const parsed = foreignAddress.safeParse({ ...existing, ...req.body })
    if (!parsed.success || parsed.data.country !== existing.country) return void res.status(400).json({ ok: false, error: 'INVALID_ADDRESS' })
    const a = parsed.data
    db.transaction(() => {
      if (is_default) db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(req.user!.id)
      db.prepare('UPDATE addresses SET label=?, recipient=?, street=?, city=?, region=?, postal_code=?, is_default=? WHERE id=?')
        .run(a.label, a.recipient, a.street, a.city, a.region, a.postal_code, is_default === undefined ? existing.is_default : Number(!!is_default), existing.id)
    })()
    return void res.json({ ok: true, data: db.prepare('SELECT * FROM addresses WHERE id = ?').get(existing.id) })
  }
  if ((street && street.length > 255) || (city && city.length > 100) || (label && label.length > 100) || (area && area.length > 100) || (block && block.length > 100) || (building && building.length > 100)) {
    res.status(400).json({ ok: false, error: 'Field too long. Max: street 255, city 100, label 100, area 100, block 100, building 100' })
    return
  }
  const hasCoords = typeof latitude === 'number' && typeof longitude === 'number'
  const txn = db.transaction(() => {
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
    return db.prepare('SELECT * FROM addresses WHERE id = ?').get(Number(req.params.id))
  })
  const address = txn()
  res.json({ ok: true, data: address })
})

router.delete('/:id', requireAuth, (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user!.id)
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Address not found' })
    return
  }
  try {
    db.prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id)
    res.json({ ok: true, data: null })
  } catch (e: unknown) {
    if (e && typeof e === 'object' && 'code' in e && (e as Record<string, unknown>).code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      res.status(409).json({ ok: false, error: 'Cannot delete address linked to existing orders' })
      return
    }
    throw e
  }
})

export default router
