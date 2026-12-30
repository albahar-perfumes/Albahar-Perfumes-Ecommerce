import { Router } from 'express'
import { z } from 'zod'
import { getDb } from '../db/index.js'
import { logAdminAction } from '../lib/audit.js'
import { validateOrderItems } from '../lib/createOrder.js'
import { isCountry } from '../lib/destinations.js'
import { destinationInput, destinationProblem, openDestinations, productShippingInput, quoteExport, readDestinations, readProductShipping } from '../lib/international.js'
import { packNMoveReady } from '../lib/packNMove.js'
import { requirePermission } from '../middleware/auth.js'

export const shipping = Router()
shipping.get('/shipping/destinations', (_req, res) => {
  const data = openDestinations(getDb()).map(({ country, estimate, duties }) => ({ country, estimate, duties }))
  res.set('Cache-Control', 'no-store').json({ ok: true, data })
})

shipping.post('/shipping/quote', (req, res) => {
  const items = validateOrderItems(req.body?.items)
  if ('error' in items) return void res.status(400).json({ ok: false, error: items.error })
  const result = quoteExport(getDb(), req.body.country, items.items)
  if (!result) return void res.status(409).json({ ok: false, error: 'DESTINATION_CLOSED' })
  res.set('Cache-Control', 'no-store').json({ ok: true, data: result.quote })
})

export const adminShipping = Router()
const manage = requirePermission('edit_store_settings')
const revision = z.number().int().nonnegative()

adminShipping.get('/destinations', manage, (_req, res) => {
  res.json({ ok: true, data: { ready: packNMoveReady(), destinations: readDestinations(getDb()) } })
})

adminShipping.put('/destinations/:country', manage, (req, res) => {
  const { country } = req.params
  const parsed = z.object({ revision, destination: destinationInput }).strict().safeParse(req.body)
  if (!isCountry(country) || !parsed.success) return void res.status(400).json({ ok: false, error: 'Invalid destination' })
  const db = getDb(), { destination } = parsed.data
  const problem = destinationProblem(destination, db)
  if (problem) return void res.status(422).json({ ok: false, error: problem })
  const saved = db.transaction(() => {
    const result = db.prepare('UPDATE destinations SET data=?, revision=revision+1 WHERE country=? AND revision=?')
      .run(JSON.stringify(destination), country, parsed.data.revision)
    if (result.changes) logAdminAction(req.user!.id, 'edit_destination', 'destination', 0, { country, ...destination })
    return result.changes
  })()
  if (!saved) return void res.status(409).json({ ok: false, error: 'DESTINATION_CHANGED' })
  res.json({ ok: true, data: readDestinations(db).find(d => d.country === country) })
})

const editProducts = requirePermission('edit_products_and_stock')
adminShipping.get('/products/:id/shipping', editProducts, (req, res) => {
  res.json({ ok: true, data: readProductShipping(getDb(), Number(req.params.id)) ?? null })
})

adminShipping.put('/products/:id/shipping', editProducts, (req, res) => {
  const parsed = z.object({ revision, shipping: productShippingInput }).strict().safeParse(req.body)
  if (!parsed.success) return void res.status(400).json({ ok: false, error: 'Invalid shipping details' })
  const db = getDb(), id = Number(req.params.id), { shipping } = parsed.data
  if (!db.prepare('SELECT 1 FROM products WHERE id=?').get(id)) return void res.status(404).json({ ok: false, error: 'Product not found' })
  const sizes = db.prepare('SELECT id FROM product_variants WHERE product_id=?').pluck().all(id) as number[]
  const keys = new Set((sizes.length ? sizes : [0]).map(String))
  shipping.parcels = Object.fromEntries(Object.entries(shipping.parcels).filter(([size]) => keys.has(size)))
  const saved = db.transaction(() => {
    // Revision 0 means that the form found nothing saved yet.
    const result = parsed.data.revision
      ? db.prepare('UPDATE product_shipping SET data=?, revision=revision+1 WHERE product_id=? AND revision=?').run(JSON.stringify(shipping), id, parsed.data.revision)
      : db.prepare('INSERT INTO product_shipping (product_id, data) VALUES (?, ?) ON CONFLICT DO NOTHING').run(id, JSON.stringify(shipping))
    if (result.changes) logAdminAction(req.user!.id, 'edit_product_shipping', 'product', id, shipping)
    return result.changes
  })()
  if (!saved) return void res.status(409).json({ ok: false, error: 'SHIPPING_CHANGED' })
  res.json({ ok: true, data: readProductShipping(db, id) })
})
