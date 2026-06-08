import { getDb } from '../db/index.js'

const SHIPPING_FEE = process.env.DELIVERY_FEE !== undefined ? Number(process.env.DELIVERY_FEE) : 3

interface OrderItemInput {
  product_id: number
  variant_id?: number
  quantity: number
}

interface CreateOrderParams {
  userId: number
  items: OrderItemInput[]
  couponCode?: string
  notes?: string
  addressId?: number
  shippingFee?: number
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
  const { userId, items, couponCode, notes, addressId, shippingFee } = params
  const fee = shippingFee ?? SHIPPING_FEE

  let shippingAddress: string | null = null
  if (addressId) {
    const addr = db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(addressId, userId) as Record<string, unknown> | undefined
    if (addr) {
      shippingAddress = JSON.stringify({ label: addr.label, street: addr.street, city: addr.city, area: addr.area, block: addr.block, building: addr.building })
    }
  }

  const insertOrder = db.prepare(
    'INSERT INTO orders (user_id, total, discount, coupon_id, shipping_fee, address_id, shipping_address, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  )
  const insertItem = db.prepare(
    'INSERT INTO order_items (order_id, product_id, variant_id, quantity, unit_price) VALUES (?, ?, ?, ?, ?)'
  )
  const getStock = db.prepare('SELECT stock, price FROM products WHERE id = ?')
  const decrStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?')
  const getVariantStock = db.prepare('SELECT stock, price FROM product_variants WHERE id = ?')
  const decrVariantStock = db.prepare('UPDATE product_variants SET stock = stock - ? WHERE id = ? AND stock >= ?')

  const txn = db.transaction(() => {
    let total = 0
    for (const item of items) {
      if (item.variant_id) {
        const variant = getVariantStock.get(item.variant_id) as { stock: number; price: number | null } | undefined
        if (!variant || variant.stock < item.quantity) {
          throw new Error(`Insufficient stock for variant ${item.variant_id}`)
        }
        const vUpdated = decrVariantStock.run(item.quantity, item.variant_id, item.quantity)
        if (vUpdated.changes === 0) {
          throw new Error(`Stock conflict for variant ${item.variant_id}`)
        }
        total += (variant.price ?? 0) * item.quantity
      } else {
        const product = getStock.get(item.product_id) as { stock: number; price: number } | undefined
        if (!product || product.stock < item.quantity) {
          throw new Error(`Insufficient stock for product ${item.product_id}`)
        }
        const updated = decrStock.run(item.quantity, item.product_id, item.quantity)
        if (updated.changes === 0) {
          throw new Error(`Stock conflict for product ${item.product_id}`)
        }
        total += product.price * item.quantity
      }
    }
    let discount = 0
    let couponId: number | null = null

    if (couponCode) {
      ({ discount, couponId } = applyCoupon(db, couponCode, total))
    }

    const grandTotal = Math.max(total - discount + fee, 0)

    const result = insertOrder.run(userId, grandTotal, discount, couponId, fee, addressId || null, shippingAddress, notes || null)
    const orderId = result.lastInsertRowid as number

    for (const item of items) {
      let unitPrice: number
      if (item.variant_id) {
        const variant = getVariantStock.get(item.variant_id) as { stock: number; price: number | null } | undefined
        unitPrice = variant?.price ?? 0
      } else {
        const product = getStock.get(item.product_id) as { stock: number; price: number } | undefined
        unitPrice = product?.price ?? 0
      }
      insertItem.run(orderId, item.product_id, item.variant_id || null, item.quantity, unitPrice)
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
  const discount = coupon.type === 'percentage'
    ? Math.round(total * Number(coupon.value) / 100)
    : Number(coupon.value)
  return { discount, couponId: coupon.id as number }
}
