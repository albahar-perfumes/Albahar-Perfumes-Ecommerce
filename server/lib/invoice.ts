import type { Response } from 'express'
import { invoiceLayout } from './invoiceLayout.js'
import { getDb } from '../db/index.js'
import { orderItemsFor } from './orders.js'
import { getSettings } from './settings.js'
import type { Duties } from './destinations.js'

const money = (amount: number) => `${amount.toFixed(3)} KWD`

type Order = { date: string; total: number; shipping_fee: number; status: string; payment_status: 'paid' | 'refunded' | 'pending'; payment_method: 'cash_on_delivery' | 'online';
  discount: number; discount_code: string | null; country: string; duties: Duties | null }
type Item = { quantity: number; unit_price: number; list_price: number | null; product_name_en: string; variant_name_en: string | null;
  product_name_ar: string; variant_name_ar: string | null; size_ar: string | null; size_en: string | null }

function invoiceData(id: number, customerId?: number) {
  const db = getDb()
  const order = db.prepare(`SELECT date(created_at,'+3 hours') AS date, total, shipping_fee, status, payment_status, payment_method, discount, discount_code,
    country, json_extract(export_data,'$.duties') AS duties
    FROM orders WHERE id=? AND (? IS NULL OR user_id=?)`).get(id, customerId ?? null, customerId ?? null) as Order | undefined
  if (!order) return
  const refunds = db.prepare(`SELECT state,amount FROM refund_audit WHERE order_id=? AND state!='rejected' ORDER BY id`)
    .all(id) as { state: 'pending' | 'completed'; amount: number }[]
  const refunded = refunds.reduce((sum, r) => r.state === 'completed' ? sum + Math.round(r.amount * 1000) : sum, 0)
  const net = (Math.round(order.total * 1000) - refunded) / 1000
  return { order, refunds, net, settings: getSettings(), items: orderItemsFor<Item>(db, [id]) }
}

export function sendInvoice(res: Response, id: number, customerId?: number) {
  const data = invoiceData(id, customerId)
  if (!data) return void res.status(404).json({ ok: false, error: 'Order not found' })
  const { order, refunds, net, settings, items } = data
  const ar = res.req.query.lang === 'ar'
  const { pdf, row, rule } = invoiceLayout(id, ar)
  row(ar ? 'البحر للعطور' : 'AlBahar Perfumes', ar ? 'فاتورة' : 'Invoice', 19)
  row(ar ? 'مدينة الكويت، القبلة، المباركية، قطعة 7، شارع عبدالله السالم، مجمع الحفيز 96، محل 2'
    : 'Kuwait City, Al-Qibla, Al-Mubarakiya, Block 7, Abdulla Al Salem Street, Al-Hafeez Building 96, Shop 2', `ALB-${id}`)
  row([settings.phone, settings.email].filter(Boolean).join('   '), order.date)
  rule()
  row(ar ? 'المنتج' : 'Item', ar ? 'المجموع' : 'Line total', 13)
  for (const item of items) {
    const name = ar ? [item.product_name_ar, item.size_ar ?? item.variant_name_ar]
      : [item.product_name_en, item.size_en ?? item.variant_name_en]
    row(name.filter(Boolean).join(' · '), money(item.unit_price * item.quantity))
    if (item.list_price) row(ar ? 'تخفيض، السعر السابق' : 'Sale, previous unit price', money(item.list_price), 10)
    row(`${item.quantity} × ${money(item.unit_price)}`, '', 10)
  }
  rule()
  if (order.discount_code || order.discount) {
    row(`${ar ? 'رمز الخصم' : 'Discount code'} ${order.discount_code ?? ''}`, money(-order.discount))
  }
  row(ar ? 'رسوم التوصيل' : 'Delivery', money(order.shipping_fee))
  row(ar ? 'الإجمالي' : 'Total', money(order.total), 14)
  const closedUnpaid = order.payment_status === 'pending' && (order.status === 'cancelled' || order.status === 'returned')
  if (order.duties && !(closedUnpaid && order.duties === 'DAP')) {
    row(order.duties === 'DDP' ? (ar ? 'يشمل الإجمالي رسوم الاستيراد والضرائب.' : 'The total includes import duties and taxes.')
      : ar ? 'لا يشمل الإجمالي رسوم الاستيراد والضرائب. تُدفع عند التوصيل.' : 'The total excludes import duties and taxes. They are due on delivery.', '', 10)
  }
  const cash = order.payment_method === 'cash_on_delivery'
  row(ar ? 'طريقة الدفع' : 'Payment method', cash ? (ar ? 'الدفع عند الاستلام' : 'Cash on delivery') : (ar ? 'إلكتروني' : 'Online'))
  for (const refund of refunds) {
    if (refund.state === 'completed') {
      row(ar ? 'مبلغ مسترد' : 'Refund', money(-refund.amount))
    } else row(ar ? 'استرداد قيد الانتظار' : 'Refund pending', money(refund.amount))
  }
  if (order.payment_status === 'pending') {
    if (order.status === 'cancelled') row(ar ? 'تم إلغاء الطلب' : 'Order cancelled', '', 14)
    if (order.status === 'returned') row(ar ? 'تم إرجاع الطلب بالكامل' : 'Order returned in full', '', 14)
    row(ar ? 'المبلغ المستحق' : 'Amount due', money(closedUnpaid ? 0 : net), 14)
  } else if (order.payment_status === 'refunded') {
    row(ar ? 'تم الاسترداد' : 'Refunded', money(order.total), 14)
  } else row(ar ? 'مدفوع' : 'Paid', money(net), 14)
  rule()
  if (order.country !== 'KW') {
    row(ar ? `لإرجاع منتج مختوم، تواصل معنا خلال ${settings.returnDays} يوما من الاستلام. تدفع أنت تكلفة شحن الإرجاع.`
      : `To return a sealed product, contact us within ${settings.returnDays} days of delivery. You pay for return shipping.`)
  } else row(ar ? `يمكن إرجاع المنتجات المغلقة بحالتها الأصلية خلال ${settings.returnDays} يوما من الاستلام. في الفرع، نرد لك المبلغ بنفس طريقة الدفع، إلا إذا وافقت على طريقة أخرى.`
    : `Return sealed products in their original condition within ${settings.returnDays} days of delivery. At the branch, we refund you using your original payment method unless you agree to another one.`)
  pdf.pipe(res.attachment(`ALB-${id}.pdf`).set('Cache-Control', 'private, no-store'))
  pdf.end()
}
