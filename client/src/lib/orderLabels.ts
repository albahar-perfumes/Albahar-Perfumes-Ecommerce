import { i18n } from '@lingui/core'
import { cancelReported, cancelRequested, cancelSending, cancelUnknown, type Duties } from '../../../server/lib/destinations'
import { countryAbroad } from './abroad'
import { nextStatus, type OrderStep } from './orderSteps'
import type { AdminOrder, CustomsStatus, RefundMethod } from './types'

export function refundMethods(): Record<RefundMethod, string> {
  return { cash: i18n.t('Cash'), bank_transfer: i18n.t('Bank transfer'), original_card: i18n.t('Original card'), other: i18n.t('Other') }
}

export function deliveryLabel(status?: string) {
  switch (status) {
    case 'pending': return i18n.t('Waiting for driver')
    case 'dispatched': case 'accepted': return i18n.t('Driver coming to shop')
    case 'waiting_pack': return i18n.t('Driver at shop')
    case 'en_route': return i18n.t('Driver going to customer')
    case 'waiting_validation': return i18n.t('Waiting for Pack N Move to accept')
    case 'waiting_pickup': return i18n.t('Waiting for pickup')
    case 'picked_up': return i18n.t('Picked up')
    case 'delivered_to_warehouse': case 'processing': return i18n.t('At the Pack N Move warehouse')
    case 'in_transit': return i18n.t('In transit')
    case 'out_for_delivery': return i18n.t('Out for delivery')
    case cancelSending: case cancelRequested: return i18n.t('Cancellation requested')
    case cancelUnknown: case cancelReported: return i18n.t('Cancellation not confirmed')
    case 'completed': case 'delivered': return i18n.t('Delivered')
    case 'failed': return i18n.t('Not delivered')
    case 'canceled': return i18n.t('Cancelled')
    default: return status || i18n.t('Unknown')
  }
}

export function courierLabel({ delivery_id: courier, delivery_status: delivery }: AdminOrder) {
  return courier === 'reserving' ? i18n.t('Checking booking') : courier ? deliveryLabel(delivery) : i18n.t('Not booked')
}

export function dutiesLabel(duties: Duties) {
  return duties === 'DDP' ? i18n.t('DDP, the store pays') : i18n.t('DAP, the customer pays')
}

export function customsLabel(status?: CustomsStatus | null) {
  switch (status) {
    case 'waiting': return i18n.t('Waiting for customs')
    case 'held': return i18n.t('Held at customs')
    case 'cleared': return i18n.t('Cleared customs')
    default: return i18n.t('Not recorded')
  }
}

type PaymentOrder = Pick<AdminOrder, 'status' | 'payment_method' | 'payment_status' | 'upi_status'>

export function paymentLabel(order: PaymentOrder, view: 'order' | 'history' = 'order') {
  if (order.upi_status === 'refund_pending') return i18n.t('Refund pending')
  const cash = order.payment_method === 'cash_on_delivery'
  if (order.payment_status === 'paid') return cash ? i18n.t('Paid in cash') : i18n.t('Paid online')
  if (order.payment_status === 'pending') {
    if (order.status === 'cancelled' || order.status === 'returned') return i18n.t('No payment due')
    if (view === 'history') return cash ? i18n.t('Awaiting cash payment') : i18n.t('Awaiting online payment')
    return cash ? i18n.t('Cash pending') : i18n.t('Online pending')
  }
  return statusLabel(order.payment_status)
}

export function branchLabel(key: string) {
  switch (key) {
    case 'fahad': return i18n.t('Fahad Al Ahmad')
    case 'qurain': return i18n.t('Qurain')
    case 'bneid': return i18n.t('Bneid Al Qar')
    default: return key
  }
}

/** The list has room for only a short label beside each order. */
export function stepLabel(step: OrderStep, order: AdminOrder, short = false) {
  switch (step) {
    case 'booking': return i18n.t('Check booking')
    case 'pack': return short ? i18n.t('Book courier') : i18n.t('Packed, book courier')
    case 'retry': return short ? i18n.t('Pack again') : i18n.t('Return to confirmed')
    case 'advance': return order.status === 'placed' ? i18n.t('Confirm') : statusLabel(nextStatus(order.status))
    case 'check': return short ? i18n.t('Check') : countryAbroad(order) ? i18n.t('Check with Pack N Move') : i18n.t('Check with Armada')
    case 'fail': return i18n.t('Not delivered')
    case 'cash': return order.payment_status === 'pending' ? i18n.t('Cash collected') : i18n.t('Cash not collected')
    case 'markPaid': return i18n.t('Mark Paid')
    case 'checkRefund': return short ? i18n.t('Check refund') : i18n.t('Check uPayments refund')
    case 'refund': return i18n.t('Refund')
    case 'return': return i18n.t('Record return')
    case 'settle': return short ? i18n.t('Mark received') : i18n.t('Mark settlement received')
    case 'cancel': return i18n.t('Cancel order')
  }
}

/** Kuwait time. Orders from today show only the time. */
export function orderTime(value: string, locale: string, full = false) {
  const date = new Date(value.replace(' ', 'T') + 'Z')
  const language = locale === 'ar' ? 'ar-KW-u-nu-latn' : 'en-KW'
  const day = (time: Date) => time.toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuwait' })
  const today = day(new Date()), then = day(date)
  if (!full && today === then) return date.toLocaleString(language, { timeZone: 'Asia/Kuwait', timeStyle: 'short' })
  return date.toLocaleString(language, { timeZone: 'Asia/Kuwait', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
    year: full || today.slice(0, 4) !== then.slice(0, 4) ? 'numeric' : undefined })
}

export function customerStatusLabel(status: string) {
  return status === 'delivery_failed' ? i18n.t('Not delivered') : statusLabel(status)
}

export function statusLabel(s: string): string {
  switch (s) {
    case 'all': return i18n.t('All')
    case 'placed': return i18n.t('Placed')
    case 'confirmed': return i18n.t('Confirmed')
    case 'packed': return i18n.t('Packed')
    case 'dispatched': return i18n.t('Dispatched')
    case 'delivered': return i18n.t('Delivered')
    case 'delivery_failed': return i18n.t('Delivery failed')
    case 'cancelled': return i18n.t('Cancelled')
    case 'returned': return i18n.t('Returned')
    case 'partial_return': return i18n.t('Partial return')
    case 'refused': return i18n.t('Refused delivery')
    case 'cash_restored': return i18n.t('Cash on delivery restored')
    case 'refund': return i18n.t('Refund')
    case 'refund_pending': return i18n.t('Refund pending')
    case 'refund_rejected': return i18n.t('uPayments rejected the refund')
    case 'refund_confirmed': return i18n.t('uPayments confirmed the refund')
    case 'paid': return i18n.t('Paid')
    case 'received': return i18n.t('Received')
    case 'pending': return i18n.t('Pending')
    case 'refunded': return i18n.t('Refunded')
    default: return s
  }
}

export function settlementLabel(status: string) {
  return status === 'pending' ? i18n.t({ id: 'settlement.pending', message: 'Pending' }) : statusLabel(status)
}

export function statusTone(status: string) {
  return ['delivery_failed', 'cancelled'].includes(status) ? 'text-destructive' : status === 'delivered' ? 'text-success' : 'text-primary-text'
}
