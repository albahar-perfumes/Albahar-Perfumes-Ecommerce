import type Database from 'better-sqlite3'
import type { quoteItems } from './pricing.js'
import { deliveryPhone } from './refusals.js'

interface DiscountCode {
  id: number; type: 'percentage' | 'fixed'; value: number; min_order: number; active: number
  starts_at: string | null; expires_at: string | null; applies_to_sale_items: number
  usage_limit: number | null; used_count: number; per_customer_limit: number | null
}

export function discountFor(db: Database.Database, code: unknown, quote: ReturnType<typeof quoteItems>, rawPhone: unknown) {
  const phone = deliveryPhone(rawPhone)
  const coupon = typeof code === 'string' ? db.prepare('SELECT * FROM coupons WHERE code=?').get(code.trim().toUpperCase()) as DiscountCode | undefined : undefined
  if (!coupon) return { error: 'COUPON_NOT_FOUND' } as const
  if (!coupon.active) return { error: 'COUPON_INACTIVE' } as const
  const now = Date.now()
  if (coupon.starts_at && Date.parse(coupon.starts_at) > now) return { error: 'COUPON_NOT_STARTED' } as const
  if (coupon.expires_at && Date.parse(coupon.expires_at) <= now) return { error: 'COUPON_EXPIRED' } as const
  if (coupon.usage_limit && coupon.used_count >= coupon.usage_limit) return { error: 'COUPON_USAGE_EXHAUSTED' } as const
  if (coupon.per_customer_limit) {
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) return { error: 'COUPON_PHONE_REQUIRED' } as const
    const count = db.prepare(`SELECT count(*) FROM redemptions WHERE coupon_id=? AND phone=? AND voided_at IS NULL`)
      .pluck().get(coupon.id, phone) as number
    if (count >= coupon.per_customer_limit) return { error: 'COUPON_PHONE_LIMIT' } as const
  }
  if (quote.subtotal < coupon.min_order) return { error: 'MIN_ORDER_NOT_MET' } as const
  const eligible = quote.lines.filter(l => l.list_price === null || coupon.applies_to_sale_items)
  const fils = eligible.reduce((sum, l) => sum + Math.round(l.price * 1000) * l.quantity, 0)
  if (!eligible.length) return { error: 'COUPON_SALE_ITEMS' } as const
  const amount = coupon.type === 'percentage' ? Math.round(fils * coupon.value / 100) : Math.round(coupon.value * 1000)
  if (amount <= 0 || !fils) return { error: 'COUPON_INVALID' } as const
  return { couponId: coupon.id, phone, discount: Math.min(fils, amount) / 1000, skipped: eligible.length !== quote.lines.length }
}
