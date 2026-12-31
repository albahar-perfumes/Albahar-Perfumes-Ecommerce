import { i18n } from '@lingui/core'
import { cancelUnknown, isCancelling } from '../../../server/lib/destinations'
import { countryAbroad } from './abroad'
import type { AdminOrder, Permission } from './types'

/** Steps that ask staff for details or a confirmation before anything changes. */
export type OrderForm = 'pack' | 'cancel' | 'cash' | 'return' | 'refund' | 'checkRefund' | 'settle' | 'markPaid'
/** Everything staff can do next with an order. "booking" is the unconfirmed courier booking shown on the order. */
export type OrderStep = OrderForm | 'booking' | 'retry' | 'advance' | 'check' | 'fail'
export type OrderSteps = Partial<Record<OrderStep, Permission>>

/** Items the customer still has, with the quantity left to return. */
export function returnable(order: AdminOrder) {
  const returned = new Map<number, number>()
  for (const event of order.history ?? []) {
    for (const i of event.items ?? []) returned.set(i.item_id, (returned.get(i.item_id) ?? 0) + i.quantity)
  }
  return (order.items ?? []).map(item => ({ ...item, left: item.quantity - (returned.get(item.id) ?? 0) })).filter(i => i.left > 0)
}

/** The steps this order allows, with the permission each one needs. */
export function orderSteps(order: AdminOrder): OrderSteps {
  const { status, delivery_id: courier, delivery_status: delivery, payment_status: payment, upi_status: gateway } = order
  const cash = order.payment_method === 'cash_on_delivery'
  const pending = gateway === 'refund_pending'
  const closed = !courier || delivery === 'failed' || delivery === 'canceled'
  const steps: OrderSteps = {}
  if (courier === 'reserving') steps.booking = 'pack_and_book_courier'
  else if (!closed && ['confirmed', 'packed', 'dispatched'].includes(status)) steps.check = 'pack_and_book_courier'
  // Pack N Move does not document its tracking events, so staff can record the steps that the shop does not recognize.
  if (steps.check && countryAbroad(order) && !isCancelling(delivery)) {
    if (status !== 'confirmed') steps.advance = 'pack_and_book_courier'
    if (status === 'dispatched') steps.fail = 'pack_and_book_courier'
  }
  if (closed) {
    if (status === 'confirmed' && (payment === 'paid' || (cash && payment === 'pending')) && !pending) steps.pack = 'pack_and_book_courier'
    if (status === 'delivery_failed') steps.retry = 'pack_and_book_courier'
    if (status === 'packed' || status === 'dispatched' || (status === 'placed' && !gateway)) steps.advance = 'pack_and_book_courier'
  }
  if (cash && ['delivered', 'returned'].includes(status)) steps.cash = 'record_payments_and_refunds'
  if (!cash && !gateway && status !== 'cancelled' && payment === 'pending') steps.markPaid = 'record_payments_and_refunds'
  if (pending) steps.checkRefund = 'record_payments_and_refunds'
  if (payment === 'paid' && !pending && (order.refundable_fils ?? 0) > 0) steps.refund = 'record_payments_and_refunds'
  if (status === 'delivered' && returnable(order).length) steps.return = 'record_payments_and_refunds'
  if (order.settlement_status === 'pending') steps.settle = 'mark_settlements_received'
  if (['placed', 'confirmed', 'packed', 'delivery_failed'].includes(status) && courier !== 'reserving' && delivery !== 'retrying' && (!isCancelling(delivery) || delivery === cancelUnknown)) steps.cancel = 'cancel_orders'
  return steps
}

/** The one step to put beside the order in the list. */
export function mainStep(order: AdminOrder, steps: OrderSteps, allowed: (permission: Permission) => boolean) {
  const { status, payment_status: payment } = order
  const first: OrderStep[] = ['booking', 'pack', 'retry', 'check', 'advance', 'checkRefund', 'markPaid']
  if (order.queue === 'refund') first.push('refund')
  if (status === 'delivered' && payment === 'pending') first.push('cash')
  if (['delivered', 'returned'].includes(status)) first.push('settle')
  return first.find(step => { const permission = steps[step]; return permission && allowed(permission) })
}

const next: Record<string, string | undefined> = { placed: 'confirmed', delivery_failed: 'confirmed', packed: 'dispatched', dispatched: 'delivered' }
export function nextStatus(status: string) { return next[status] ?? '' }

export function stepError(code: string) {
  switch (code) {
    case 'STALE_ORDER': return i18n.t('This order changed before you saved. We did not save your changes. Check the order history before trying again.')
    case 'RETURN_WINDOW': return i18n.t('This order has no verified delivery within the return window.')
    case 'REFUND_RECORDED': return i18n.t('You cannot change the payment status because a refund has already been recorded for this order.')
    case 'SETTLEMENT_RECEIVED': return i18n.t('You cannot change the payment status because the store has received the settlement for this order.')
    case 'INVALID_RETURN': return i18n.t('Check the remaining quantities before recording this return.')
    case 'REFUND_UNCONFIRMED': return i18n.t('Refund unconfirmed. Check uPayments before trying again.')
    default: return i18n.t('Could not confirm this change. Check the order history before trying again.')
  }
}
