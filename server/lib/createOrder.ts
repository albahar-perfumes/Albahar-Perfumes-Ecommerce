import { getDb } from '../db/index.js'
import { getSettings, shopSettings } from './settings.js'
import { startOrder } from './orderState.js'
import { blockedPhones, deliveryPhone } from './refusals.js'
import { isKuwaitAddress } from './kuwaitAddressData.js'
import { quoteItems, type Line as OrderItemInput } from './pricing.js'
import { discountFor } from './discounts.js'
import { quoteExport, type ForeignAddress } from './international.js'
import type { Duties, ExportRecord } from './destinations.js'

// Item validation is part of order intake's interface: every caller (customer
// orders, guest checkout, admin drafts) crosses this one validator. Prices are
// resolved server-side; no client-supplied unit_price is accepted.
export function validateOrderItems(items: unknown): { error: string } | { items: OrderItemInput[] } {
  if (!Array.isArray(items) || items.length === 0) {
    return { error: 'Items required' }
  }
  for (const item of items) {
    const it = item as Record<string, unknown>
    if (!it || !Number.isSafeInteger(it.product_id) || !Number.isSafeInteger(it.quantity) || Number(it.quantity) < 1) {
      return { error: 'Invalid item data' }
    }
    if (it.variant_id != null && (!Number.isSafeInteger(it.variant_id) || Number(it.variant_id) < 1)) {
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
  guestName?: string
  orderSource?: { source: string | null; medium: string | null; campaign: string | null }
  checkout?: {
    expectedTotal?: number
    expectedDiscount?: number
    expectedShippingFee?: number
    expectedCouponSkipped?: boolean
    phone?: string
    method: 'online' | 'cash_on_delivery'
    expectedDuties?: Duties
    expectedEstimate?: { locale: 'ar' | 'en'; text: string }
  }
  notes?: string
  addressId?: number
  /** An address abroad typed at checkout. It stays on the order and never joins the account's saved addresses. */
  address?: ForeignAddress
  shippingFee?: number
  wholesale?: boolean
  expectedSubtotal?: number
  expectedPrices?: unknown
  staffId?: number
  /** Save the price type of a manual order as the customer's setting. */
  rememberPriceType?: boolean
}

interface CreateOrderResult {
  orderId: number
  grandTotal: number
  discount: number
}

// Guests can share an email. Only Kuwait checkout uses the buyer's name as the recipient.
export const orderGuestName = `CASE WHEN o.guest_locale IS NOT NULL THEN CASE
  WHEN o.country<>'KW' THEN nullif(trim(json_extract(o.export_data, '$.guestName')), '')
  WHEN json_valid(o.shipping_address) THEN CASE WHEN json_type(o.shipping_address, '$.recipient')='text'
    THEN nullif(trim(json_extract(o.shipping_address, '$.recipient')), '') END END END`

export function parseOrderShipping<T extends Record<string, unknown>>(order: T): T {
  const addr = order.shipping_address
  if (addr && typeof addr === 'string') {
    try {
      return { ...order, shipping_address: JSON.parse(addr) }
    } catch {  }
  }
  return order
}

/** Splits a discount over the lines it applies to, by their value. The shares add up to the discount exactly. */
function paidFils(lines: { price: number; quantity: number }[], eligible: object[], discount: number) {
  const value = (line: { price: number; quantity: number }) => Math.round(line.price * 1000) * line.quantity
  const base = lines.reduce((sum, line) => eligible.includes(line) ? sum + value(line) : sum, 0)
  const off = Math.round(discount * 1000)
  let seen = 0
  return lines.map(line => {
    if (!off || !eligible.includes(line)) return value(line)
    const before = Math.round(off * seen / base)
    seen += value(line)
    return value(line) - (Math.round(off * seen / base) - before)
  })
}

function amountChanged(expected: number | undefined, actual: number) {
  return expected !== undefined && (!Number.isFinite(expected) || Math.round(expected * 1000) !== Math.round(actual * 1000))
}

export function createOrder(params: CreateOrderParams): CreateOrderResult {
  const db = getDb()
  const { userId, items, couponCode, notes, addressId, shippingFee, wholesale, staffId } = params

  let shippingAddress: string | null = null
  let country = 'KW'
  const method = params.checkout?.method ?? 'online'
  const cash = method === 'cash_on_delivery'
  if (params.address || addressId) {
    const addr: Record<string, unknown> | undefined = params.address ?? db.prepare<unknown[], Record<string, unknown>>('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(addressId, userId)
    if (cash && (!addr || !isKuwaitAddress(addr))) throw new Error('CASH_ADDRESS')
    if (addr && addr.country !== 'KW') {
      // Only the shop's checkout shows the duties, the restrictions and the fee for another country.
      if (!params.checkout || staffId) throw new Error('INTERNATIONAL_CHECKOUT_ONLY')
      country = String(addr.country)
      shippingAddress = JSON.stringify({ label: addr.label, country, recipient: addr.recipient, street: addr.street, city: addr.city,
        region: addr.region, postal_code: addr.postal_code, phone: params.checkout.phone })
    } else if (addr) {
      shippingAddress = JSON.stringify({ label: addr.label, recipient: params.guestName, street: addr.street, city: addr.city, area: addr.area, block: addr.block, building: addr.building, floor: addr.floor, apartment: addr.apartment, latitude: addr.latitude, longitude: addr.longitude, phone: params.checkout?.phone })
    }
  }
  if (cash && !shippingAddress) throw new Error('CASH_ADDRESS')

  const insertOrder = db.prepare(
    `INSERT INTO orders (user_id, total, discount, coupon_id, shipping_fee, address_id, shipping_address, notes,
      discount_code, guest_locale, utm_source, utm_medium, utm_campaign, country, export_data)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT code FROM coupons WHERE id=?), ?, ?, ?, ?, ?, ?)`
  )
  const insertItem = db.prepare(
    `INSERT INTO order_items (order_id, product_id, variant_id, quantity, unit_price, list_price, paid_fils,
       size_ar, size_en, product_name_ar, product_name_en, product_sku)
     SELECT @orderId, p.id, v.id, @quantity, @unit, @listPrice, @paidFils,
       coalesce(v.name_ar,p.volume,''), coalesce(v.name_en,p.volume,''), p.name_ar, p.name_en, p.sku
     FROM products p LEFT JOIN product_variants v ON v.id=@variant_id AND v.product_id=p.id WHERE p.id=@product_id`
  )
  const decrStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?')
  const decrVariantStock = db.prepare('UPDATE product_variants SET stock = stock - ? WHERE id = ? AND stock >= ?')

  const txn = db.transaction(() => {
    if (cash && blockedPhones([deliveryPhone(params.checkout?.phone)]).size) throw new Error('CASH_BLOCKED')
    const quote = quoteItems(db, items, wholesale)
    const total = quote.subtotal
    // Equal totals can hide a Sale moving between sizes. Never bill a client price.
    const expected = params.expectedPrices
    if (expected !== undefined && (!Array.isArray(expected) || expected.length !== quote.lines.length ||
      quote.lines.some((line, i) => line.price !== expected[i]?.price || line.list_price !== expected[i]?.list_price))) {
      throw new Error('CHECKOUT_TOTAL_CHANGED')
    }
    // Older clients confirm prices only. Product and size names can change independently.
    if (expected && quote.lines.some((line, i) =>
      (expected[i].product_name_en !== undefined && line.product_name_en !== expected[i].product_name_en) ||
      (expected[i].product_name_ar !== undefined && line.product_name_ar !== expected[i].product_name_ar) ||
      (expected[i].product_sku !== undefined && line.product_sku !== expected[i].product_sku))) {
      throw new Error('CHECKOUT_PRODUCT_CHANGED')
    }
    if (expected && quote.lines.some((line, i) =>
      (expected[i].size_en !== undefined && line.size_en !== expected[i].size_en) ||
      (expected[i].size_ar !== undefined && line.size_ar !== expected[i].size_ar))) {
      throw new Error('CHECKOUT_SIZE_CHANGED')
    }
    if (staffId) {
      if (params.expectedSubtotal !== undefined && params.expectedSubtotal !== total) throw new Error('CHECKOUT_TOTAL_CHANGED')
      if (params.rememberPriceType) db.prepare("UPDATE users SET is_wholesale=? WHERE id=? AND role='customer'").run(wholesale ? 1 : 0, userId)
    }
    const parcel = country === 'KW' ? null : quoteExport(db, country, items)
    if (country !== 'KW' && !parcel) throw new Error('DESTINATION_CLOSED')
    if (parcel && params.checkout?.expectedDuties !== parcel.quote.duties) throw new Error('CHECKOUT_TOTAL_CHANGED')
    const shown = params.checkout?.expectedEstimate
    if (shown && shown.text !== (parcel ? parcel.quote.estimate : shopSettings().deliveryEstimate)[shown.locale]) {
      throw new Error('CHECKOUT_ESTIMATE_CHANGED')
    }

    // The quote has already verified ownership and required sizes. Reserve each
    // line with a guarded write, including repeated sizes in the same order.
    for (const item of items) {
      const update = item.variant_id ? decrVariantStock : decrStock
      const id = item.variant_id ?? item.product_id
      if (!update.run(item.quantity, id, item.quantity).changes) throw new Error(`Insufficient stock for ${item.variant_id ? 'variant' : 'product'} ${id}`)
    }
    const phone = params.checkout?.phone || (couponCode && db.prepare('SELECT phone FROM users WHERE id=?').pluck().get(userId))
    const redemption = couponCode ? discountFor(db, couponCode, quote, phone) : null
    if (redemption?.error) throw new Error(redemption.error)
    const discount = redemption?.discount ?? 0
    const couponId = redemption?.couponId ?? null

    let exported: ExportRecord | null = null
    let abroad: { fee: number; freeOver: number | null } | null = null
    if (parcel) {
      const { blocked, fee, freeOver, duties, estimate } = parcel.quote
      if (blocked.length) throw new Error('EXPORT_BLOCKED')
      if (fee === null) throw new Error('EXPORT_TOO_HEAVY')
      // The carrier refuses to declare less than this at customs.
      if (Math.round((total - discount) * 1000) < 100) throw new Error('EXPORT_VALUE')
      abroad = { fee, freeOver }
      const paid = paidFils(quote.lines, redemption?.eligible ?? [], discount)
      exported = { duties, estimate, guestName: params.guestName,
        lines: parcel.lines.map((line, i) => ({ ...line, unitPrice: quote.lines[i].price, paidFils: paid[i] })) }
    }
    const threshold = abroad ? abroad.freeOver : params.checkout ? getSettings().freeDeliveryThreshold : null
    const fee = threshold !== null && Math.round((total - discount) * 1000) >= Math.round(threshold * 1000) ? 0 : abroad?.fee ?? shippingFee ?? 0
    const grandTotal = Math.round((total - discount + fee) * 1000) / 1000
    if (params.checkout?.expectedTotal !== undefined && params.checkout.expectedTotal !== grandTotal) {
      throw new Error('CHECKOUT_TOTAL_CHANGED')
    }
    // Even a fixed discount can change each bottle's refund if it starts or stops covering sale items.
    if (redemption && params.checkout?.expectedCouponSkipped !== undefined && params.checkout.expectedCouponSkipped !== redemption.skipped) {
      throw new Error('CHECKOUT_COUPON_SALE_CHANGED')
    }
    // A larger discount can cost the shopper free delivery and change what each bottle is worth on return.
    if (amountChanged(params.checkout?.expectedDiscount, discount) || amountChanged(params.checkout?.expectedShippingFee, fee)) {
      throw new Error('CHECKOUT_BREAKDOWN_CHANGED')
    }
    if (!staffId && method === 'online' && grandTotal <= 0) throw new Error('MIN_ORDER_NOT_MET')
    if (cash && (grandTotal <= 0 || grandTotal > getSettings().cashOrderLimit)) throw new Error('CASH_LIMIT')

    const result = insertOrder.run(userId, grandTotal, discount, couponId, fee, addressId || null, shippingAddress, notes || null,
      couponId, params.guestLocale ?? null, params.orderSource?.source ?? null, params.orderSource?.medium ?? null,
      params.orderSource?.campaign ?? null, country, exported && JSON.stringify(exported))
    const orderId = result.lastInsertRowid as number
    if (couponId && redemption) {
      db.prepare('UPDATE coupons SET used_count=used_count+1 WHERE id=?').run(couponId)
      db.prepare(`INSERT INTO redemptions(order_id,coupon_id,phone,subtotal,discount,partner_id)
        SELECT ?,id,?,?,?,partner_id FROM coupons WHERE id=?`)
        .run(orderId, redemption.phone, quote.subtotal, discount, couponId)
    }
    startOrder(orderId, staffId, method)

    const domesticPaid = country === 'KW' && redemption ? paidFils(quote.lines, redemption.eligible, discount) : null
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      insertItem.run({ orderId, product_id: item.product_id, variant_id: item.variant_id || null,
        quantity: item.quantity, unit: quote.lines[i].price, listPrice: quote.lines[i].list_price,
        paidFils: domesticPaid?.[i] ?? null })
    }

    return { orderId, grandTotal, discount }
  })

  return txn.immediate()
}
