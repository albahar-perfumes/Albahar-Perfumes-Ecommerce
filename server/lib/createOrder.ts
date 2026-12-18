import { getDb } from '../db/index.js'
import { getSettings } from './settings.js'
import { startOrder } from './orderState.js'
import { blockedPhones, deliveryPhone } from './refusals.js'
import { isKuwaitAddress } from './kuwaitAddressData.js'

interface OrderItemInput {
  product_id: number
  variant_id?: number
  quantity: number
}

// Item validation is part of order intake's interface: every caller (customer
// orders, guest checkout, admin drafts) crosses this one validator. Prices are
// resolved server-side; no client-supplied unit_price is accepted.
export function validateOrderItems(items: unknown): { error: string } | { items: OrderItemInput[] } {
  if (!items || !Array.isArray(items) || items.length === 0) {
    return { error: 'Items required' }
  }
  for (const item of items) {
    const it = item as Record<string, unknown>
    if (typeof it.product_id !== 'number' || typeof it.quantity !== 'number' || it.quantity < 1) {
      return { error: 'Invalid item data' }
    }
    if (it.variant_id != null && typeof it.variant_id !== 'number') {
      return { error: 'Invalid variant_id' }
    }
  }
  return { items: items as OrderItemInput[] }
}

interface CreateOrderParams {
  userId: number
  items: OrderItemInput[]
  couponCode?: string
  guestLocale?: 'en' | 'ar'
  checkout?: { expectedTotal?: number; phone?: string; method: 'online' | 'cash_on_delivery' }
  notes?: string
  addressId?: number
  shippingFee?: number
  /** Admin draft orders bill at the wholesale price when the product has one. */
  wholesale?: boolean
  staffId?: number
}

interface CreateOrderResult {
  orderId: number
  grandTotal: number
  discount: number
}

export function parseOrderShipping<T extends Record<string, unknown>>(order: T): T {
  const addr = order.shipping_address
  if (addr && typeof addr === 'string') {
    try {
      return { ...order, shipping_address: JSON.parse(addr) }
    } catch {  }
  }
  return order
}

export function createOrder(params: CreateOrderParams): CreateOrderResult {
  const db = getDb()
  const { userId, items, couponCode, notes, addressId, shippingFee, wholesale, staffId } = params

  let shippingAddress: string | null = null
  const method = params.checkout?.method ?? 'online'
  const cash = method === 'cash_on_delivery'
  if (addressId) {
    const addr = db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(addressId, userId) as Record<string, unknown> | undefined
    if (cash && (!addr || !isKuwaitAddress(addr))) throw new Error('CASH_ADDRESS')
    if (addr) {
      shippingAddress = JSON.stringify({ label: addr.label, street: addr.street, city: addr.city, area: addr.area, block: addr.block, building: addr.building, floor: addr.floor, apartment: addr.apartment, latitude: addr.latitude, longitude: addr.longitude, phone: params.checkout?.phone })
    }
  }
  if (cash && !shippingAddress) throw new Error('CASH_ADDRESS')

  const insertOrder = db.prepare(
    `INSERT INTO orders (user_id, total, discount, coupon_id, shipping_fee, address_id, shipping_address, notes, discount_code, guest_locale)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT code FROM coupons WHERE id=?), ?)`
  )
  const insertItem = db.prepare(
    `INSERT INTO order_items (order_id, product_id, variant_id, quantity, unit_price, list_price, size_ar, size_en)
     SELECT @orderId, p.id, v.id, @quantity, @unit,
       CASE WHEN @retail AND p.compare_at_price>@unit THEN p.compare_at_price END,
       coalesce(v.name_ar,p.volume,''), coalesce(v.name_en,p.volume,'')
     FROM products p LEFT JOIN product_variants v ON v.id=@variant_id AND v.product_id=p.id WHERE p.id=@product_id`
  )
  const getStock = db.prepare('SELECT stock, price, wholesale_price, EXISTS(SELECT 1 FROM product_variants pv WHERE pv.product_id = products.id) AS has_variants FROM products WHERE products.id = ?')
  const decrStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?')
  const getVariantStock = db.prepare('SELECT pv.stock, pv.price, p.price AS product_price, p.wholesale_price FROM product_variants pv JOIN products p ON p.id = pv.product_id WHERE pv.id = ? AND pv.product_id = ?')
  const decrVariantStock = db.prepare('UPDATE product_variants SET stock = stock - ? WHERE id = ? AND stock >= ?')

  const txn = db.transaction(() => {
    if (cash && blockedPhones([deliveryPhone(params.checkout?.phone)]).size) throw new Error('CASH_BLOCKED')
    let total = 0
    const itemUnitPrices: number[] = []
    for (const item of items) {
      if (item.variant_id) {
        // Ownership is part of the lookup: a variant of another product must
        // never be billable or decrementable through this interface.
        const variant = getVariantStock.get(item.variant_id, item.product_id) as { stock: number; price: number | null; product_price: number; wholesale_price: number | null } | undefined
        if (!variant) {
          throw new Error(`Variant ${item.variant_id} does not belong to product ${item.product_id}`)
        }
        if (variant.stock < item.quantity) {
          throw new Error(`Insufficient stock for variant ${item.variant_id}`)
        }
        const vUpdated = decrVariantStock.run(item.quantity, item.variant_id, item.quantity)
        if (vUpdated.changes === 0) {
          throw new Error(`Stock conflict for variant ${item.variant_id}`)
        }
        // Null variant price falls back to the product (same fallback the
        // client applies when displaying) — never billed as 0. Variant prices
        // are fixed per-size retail prices: wholesale applies only to
        // product-level lines (and to null-price variants via this fallback).
        const unit = variant.price ?? (wholesale ? variant.wholesale_price ?? variant.product_price : variant.product_price)
        itemUnitPrices.push(unit)
        total += unit * item.quantity
      } else {
        const product = getStock.get(item.product_id) as { stock: number; price: number; wholesale_price: number | null; has_variants: number } | undefined
        if (!product || product.stock < item.quantity) {
          throw new Error(`Insufficient stock for product ${item.product_id}`)
        }
        // One stock ledger per product: a product with a size ladder must be
        // consumed through its variants, never through the invisible
        // product-level bucket.
        if (product.has_variants) {
          throw new Error(`Product ${item.product_id} must be purchased through one of its sizes`)
        }
        const updated = decrStock.run(item.quantity, item.product_id, item.quantity)
        if (updated.changes === 0) {
          throw new Error(`Stock conflict for product ${item.product_id}`)
        }
        const unit = wholesale ? product.wholesale_price ?? product.price : product.price
        itemUnitPrices.push(unit)
        total += unit * item.quantity
      }
    }
    let discount = 0
    let couponId: number | null = null

    if (couponCode) {
      ({ discount, couponId } = applyCoupon(db, couponCode, total))
      if (params.checkout && !couponId) throw new Error('COUPON_INVALID')
    }

    const threshold = params.checkout ? getSettings().freeDeliveryThreshold : null
    const fee = threshold !== null && Math.round((total - discount) * 1000) >= Math.round(threshold * 1000) ? 0 : shippingFee ?? 0
    const grandTotal = Math.round((total - discount + fee) * 1000) / 1000
    if (cash && (grandTotal <= 0 || grandTotal > getSettings().cashOrderLimit)) throw new Error('CASH_LIMIT')
    if (params.checkout?.expectedTotal !== undefined && params.checkout.expectedTotal !== grandTotal) {
      throw new Error('CHECKOUT_TOTAL_CHANGED')
    }

    const result = insertOrder.run(userId, grandTotal, discount, couponId, fee, addressId || null, shippingAddress, notes || null,
      couponId, params.guestLocale ?? null)
    const orderId = result.lastInsertRowid as number
    startOrder(orderId, staffId, method)

    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      insertItem.run({ orderId, product_id: item.product_id, variant_id: item.variant_id || null,
        quantity: item.quantity, unit: itemUnitPrices[i], retail: Number(!wholesale) })
    }

    return { orderId, grandTotal, discount }
  })

  return txn()
}

export function applyCoupon(db: import('better-sqlite3').Database, couponCode: string, total: number): { discount: number; couponId: number | null } {
  const coupon = db.prepare('SELECT * FROM coupons WHERE code = ?').get(couponCode.toUpperCase()) as Record<string, unknown> | undefined
  if (!coupon || !coupon.active) return { discount: 0, couponId: null }
  if (coupon.expires_at && new Date(coupon.expires_at as string) < new Date()) return { discount: 0, couponId: null }
  if (coupon.usage_limit && (coupon.used_count as number) >= (coupon.usage_limit as number)) return { discount: 0, couponId: null }
  if (coupon.min_order && total < (coupon.min_order as number)) return { discount: 0, couponId: null }
  const incResult = db.prepare(
    'UPDATE coupons SET used_count = used_count + 1 WHERE id = ? AND (usage_limit IS NULL OR used_count < usage_limit)'
  ).run(coupon.id)
  if (incResult.changes === 0) return { discount: 0, couponId: null }
  const subtotalFils = Math.round(total * 1000)
  const discountFils = coupon.type === 'percentage'
    ? Math.round(subtotalFils * Number(coupon.value) / 100)
    : Math.round(Number(coupon.value) * 1000)
  return { discount: Math.max(0, Math.min(subtotalFils, discountFils)) / 1000, couponId: coupon.id as number }
}
