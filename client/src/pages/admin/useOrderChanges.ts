import { useEffect, useRef, useState } from 'react'
import { i18n } from '@lingui/core'
import { checkDelivery, confirmBookingAbsent, dispatchDelivery, HttpError, markOrderPaid, refreshDelivery, updateOrderStatus } from '../../lib/api'
import { countryAbroad } from '../../lib/abroad'
import { courierEvent, receiveSettlements, submitOrderAction } from '../../lib/api/admin'
import { bookShipment, linkShipment, refreshShipment, setCustomsStatus, settleCancellation } from '../../lib/api/shipping'
import { isCancelling } from '../../../../server/lib/destinations'
import { branchLabel, customsLabel, deliveryLabel, statusLabel } from '../../lib/orderLabels'
import { nextStatus, stepError } from '../../lib/orderSteps'
import type { AdminOrder, CustomsStatus } from '../../lib/types'

export interface OrderResult {
  text: string
  failed?: boolean
  // Whether a newer read of the order still supports this result.
  agrees: (order: AdminOrder) => boolean
  // The last read that had started when the result arrived. It may be older than the result.
  after?: number
  // Set by the first read after the result.
  read?: boolean
}

// Staff can leave this screen while a request is still in flight.
const pendingWrites = new Map<number, Promise<unknown>>()

/**
 * Sends one change at a time for each order. The order stays busy until the list has been read again,
 * so staff never act on details that a change has already replaced.
 */
export function useOrderChanges() {
  const [busy, setBusy] = useState(() => [...pendingWrites.keys()])
  const [results, setResults] = useState<Record<number, OrderResult | undefined>>({})
  const reads = useRef(0)
  const setResult = (id: number, result?: OrderResult) => {
    const after = reads.current
    setResults(previous => ({ ...previous, [id]: result && { ...result, after } }))
  }
  const unread = useRef(new Set<number>())
  // The newest orders read and the current refresh. A request can finish long after the render that sent it.
  const latest = useRef<AdminOrder[]>([])
  const refresh = useRef(() => {})

  function finish(id: number) {
    unread.current.add(id)
    refresh.current()
  }
  useEffect(() => {
    for (const [id, request] of pendingWrites) {
      const done = () => finish(id)
      request.then(done, done)
    }
  }, [])

  /** Call before reading the orders, and call the answer with what was read. */
  function startRead() {
    const finished = new Set(unread.current)
    const started = ++reads.current
    return (orders: AdminOrder[]) => {
      latest.current = orders
      for (const id of finished) unread.current.delete(id)
      setBusy(ids => ids.filter(id => !finished.has(id) || pendingWrites.has(id)))
      // Each read drops the results it contradicts. A change can remove its order from the list, so
      // the first read after a success also keeps the result of an order that is no longer listed.
      setResults(previous => Object.fromEntries(Object.entries(previous).flatMap(([id, result]) => {
        if (result && started <= (result.after ?? 0)) return [[id, result]]
        const now = orders.find(o => o.id === Number(id))
        const keep = result && (now ? result.agrees(now) : !result.read && !result.failed)
        return keep ? [[id, { ...result, read: true }]] : []
      })))
    }
  }

  /** Answers whether the form that sent this change can close. It stays open after a clear refusal of its details. With keepForm, every other failure keeps it open or closes it. */
  async function write<T>({ id }: AdminOrder, send: () => Promise<T>, done: (answer: T) => OrderResult | undefined, failed: (error: unknown) => string | OrderResult, keepForm?: boolean) {
    if (pendingWrites.has(id) || busy.includes(id)) return false
    setBusy(ids => [...ids, id])
    setResult(id)
    const request = send()
    pendingWrites.set(id, request)
    try {
      setResult(id, done(await request))
      return true
    } catch (error) {
      const result = failed(error)
      setResult(id, typeof result === 'string' ? { text: result, failed: true, agrees: () => true } : result)
      // After a lost answer or a newer change, the next read brings a new revision. Sending the same form again could then
      // record a refund twice, so staff must start again from the current details.
      // A cancellation that the carrier reviews was sent, so its form is done too.
      return ['STALE_ORDER', 'SHIPMENT_CANCEL_PENDING'].includes(code(error)) || !(keepForm ?? (error instanceof HttpError && error.status < 500))
    } finally {
      pendingWrites.delete(id)
      finish(id)
    }
  }

  const becomes = (status: string, text: string) => () => ({ text, agrees: (now: AdminOrder) => now.status === status })
  const code = (error: unknown) => error instanceof Error ? error.message : ''
  /** Undefined for an error that is not about Pack N Move. Only a refusal has the carrier's own words, which stay as they are. */
  const shipmentError = (error: unknown) => {
    switch (code(error)) {
      case 'SHIPMENT_UNKNOWN': return i18n.t('Pack N Move did not confirm the booking. Check its portal before you book again.')
      case 'SHIPMENT_BUSY': return i18n.t('This order cannot be shipped now. Check its latest details.')
      case 'SHIPMENT_NOT_SENT': return i18n.t('Pack N Move did not save the address, so nothing was booked. Try again.')
      case 'SHIPMENT_NOT_CONFIGURED': return i18n.t('Pack N Move is not set up on the server.')
      case 'SHIPMENT_CANCEL_REJECTED': return i18n.t('Pack N Move rejected the cancellation. The shipment continues.')
      case 'SHIPMENT_REFUSED': {
        const { reason } = (error as HttpError).data as { reason?: string | null }
        return reason ? i18n.t('Pack N Move refused this request: {reason}', { reason }) : i18n.t('Pack N Move refused this request.')
      }
    }
  }
  const updateFailed = (error: unknown) => code(error) === 'STALE_ORDER' ? stepError('STALE_ORDER') : i18n.t('Update failed')

  return {
    busy, results, startRead, latest, refresh,
    clear: (id?: number) => id === undefined ? setResults({}) : setResult(id),

    /** Books Pack N Move for an order abroad, which has no branch to choose, and Armada for the others. */
    book: (order: AdminOrder, branch: string | null, refused: () => void) => write(order, () => branch === null
      ? bookShipment(order).then(({ number }) => number) : dispatchDelivery(order, branch).then(({ code }) => code), booked => {
      // This booking can fail, and a colleague can book another courier, before its answer arrives.
      const agrees = (now: AdminOrder) => now.status === 'packed' && now.delivery_id === booked
      const now = latest.current.find(o => o.id === order.id)
      if (now && courierEvent(now) !== courierEvent(order) && !agrees(now)) return
      return { agrees, text: branch === null ? i18n.t('Pack N Move booked for order {id}. The shipment number is {number}.', { id: order.id, number: booked })
        : i18n.t('Courier booked for order {id} from {branch}.', { id: order.id, branch: branchLabel(branch) }) }
    }, error => {
      // Without its settings, the server does not start an attempt.
      if (error instanceof HttpError && error.status === 502 && code(error) !== 'SHIPMENT_NOT_CONFIGURED') refused()
      if (code(error) === 'STALE_ORDER') return stepError('STALE_ORDER')
      return shipmentError(error) ?? ((branch !== null && code(error)) || i18n.t('Dispatch failed'))
    // The form goes away by itself once the order has a booking. Until then, keep the branch staff chose.
    }, true),

    advance: (order: AdminOrder) => {
      const status = nextStatus(order.status)
      return write(order, () => updateOrderStatus(order, status), becomes(status, order.status === 'delivery_failed'
        ? i18n.t('Order {id} is ready to pack again.', { id: order.id })
        : i18n.t('Order {id} is now "{status}".', { id: order.id, status: statusLabel(status) })), updateFailed)
    },

    fail: (order: AdminOrder) => write(order, () => updateOrderStatus(order, 'delivery_failed'), becomes('delivery_failed',
      i18n.t('Order {id} is now "{status}".', { id: order.id, status: statusLabel('delivery_failed') })), updateFailed),

    cancel: (order: AdminOrder) => write(order, () => updateOrderStatus(order, 'cancelled'),
      becomes('cancelled', i18n.t('Order {id} is cancelled.', { id: order.id })),
      error => code(error) === 'SHIPMENT_CANCEL_PENDING' ? { agrees: now => isCancelling(now.delivery_status),
        text: i18n.t('Pack N Move is reviewing the cancellation. The order stays open until you record its decision.') }
        : code(error) === 'SHIPMENT_CANCEL_UNKNOWN' ? { failed: true, agrees: now => isCancelling(now.delivery_status),
          text: i18n.t('Pack N Move did not answer the cancellation. The order stays on hold.') }
        : shipmentError(error) ?? (error instanceof HttpError && error.status === 502 ? error.message : updateFailed(error))),

    markPaid: (order: AdminOrder) => write(order, () => markOrderPaid(order.id), () => ({
      text: i18n.t('Payment status for order {id} is now Paid.', { id: order.id }), agrees: now => now.payment_status === 'paid',
    }), updateFailed),

    settle: (order: AdminOrder, date: string) => write(order, () => receiveSettlements([order], date),
      () => ({ text: i18n.t('Settlement recorded.'), agrees: now => now.settlement_status === 'received' }),
      error => code(error) === 'STALE_ORDER' ? stepError('STALE_ORDER') : i18n.t('Could not confirm the settlement. Check the orders before trying again.')),

    checkBooking: (order: AdminOrder, reference: string) => write(order, () => countryAbroad(order) ? linkShipment(order, reference) : checkDelivery(order.id, reference), () => undefined,
      () => countryAbroad(order) ? i18n.t('Pack N Move did not confirm this number, or another order already uses it.') : i18n.t('Could not confirm this booking with Armada.')),

    settleCancellation: (order: AdminOrder, approved: boolean, note: string) => write(order, () => settleCancellation(order, approved, note), () => ({
      text: approved ? i18n.t('The shipment is cancelled. You can now cancel order {id} or book it again.', { id: order.id }) : i18n.t('The shipment for order {id} continues.', { id: order.id }),
      agrees: now => !isCancelling(now.delivery_status),
    }), updateFailed),

    setCustoms: (order: AdminOrder, status: CustomsStatus) => write(order, () => setCustomsStatus(order, status), () => ({
      text: i18n.t('Order {id}: {status}.', { id: order.id, status: customsLabel(status) }), agrees: now => now.customs_status === status,
    }), updateFailed),

    releaseBooking: (order: AdminOrder, reference: string, note: string) => write(order, () => confirmBookingAbsent(order.id, reference, note),
      () => undefined, () => countryAbroad(order) ? i18n.t('Could not release this booking. Refresh the order and try again.') : i18n.t('Could not confirm this booking with Armada.')),

    act: (order: AdminOrder, request: Parameters<typeof submitOrderAction>[1]) => write(order, () => submitOrderAction(order, request), result => {
      if (request.action === 'cash-payment') {
        return { agrees: now => now.payment_status === request.payment_status,
          text: request.payment_status === 'paid' ? i18n.t('Payment status for order {id} is now Paid.', { id: order.id })
            : i18n.t('Payment status for order {id} is now Pending.', { id: order.id }) }
      }
      if (request.action === 'returns') return { agrees: () => true, text: result && typeof result === 'object' && 'stock_held' in result && result.stock_held
        ? i18n.t('Return recorded. Check the order history for items that need a manual stock adjustment.')
        : i18n.t('Return recorded.') }
      if (request.action === 'refunds') return { text: i18n.t('Refund recorded.'), agrees: () => true }
    // A lost response can still leave a pending refund that needs a status check.
    }, error => request.action === 'gateway' ? i18n.t('Refund unconfirmed. Check uPayments before trying again.') : stepError(code(error)),
    // A refund that uPayments rejects is still in the history, so the form no longer matches the order.
    request.action === 'gateway' ? false : undefined),

    checkCourier: (order: AdminOrder) => {
      const { id } = order
      const shows = (...statuses: (string | undefined)[]) => (now: AdminOrder) =>
        now.booking_reference === order.booking_reference && statuses.includes(now.delivery_status)
      if (countryAbroad(order)) return write(order, () => refreshShipment(order), ({ changed, delivery_status, title }) => ({
        agrees: shows(delivery_status),
        text: changed ? i18n.t('Order {id}: Pack N Move now shows "{status}".', { id, status: deliveryLabel(delivery_status) })
          : i18n.t('Order {id}: Pack N Move shows "{title}". Nothing changed on this order.', { id, title }),
      }), () => ({ failed: true, agrees: shows(order.delivery_status),
        text: i18n.t('Could not confirm the delivery status with Pack N Move. Nothing changed on this order. Try again.') }))
      return write(order, () => refreshDelivery(id), ({ changed, delivery_status }) => {
        // The list can move on while Armada answers. Then this answer is the older of the two.
        const now = latest.current.find(o => o.id === id)
        if (!now || !shows(order.delivery_status, delivery_status)(now)) return
        return { agrees: shows(delivery_status),
          text: changed ? i18n.t('Order {id}: Armada now shows "{status}".', { id, status: deliveryLabel(delivery_status) })
            : i18n.t('Order {id}: Armada shows no change in delivery status.', { id }) }
      }, error => error instanceof HttpError && error.message === 'ARMADA_UNCONFIRMED'
        ? { failed: true, agrees: shows(order.delivery_status),
          text: i18n.t('Could not confirm the delivery status with Armada. Nothing changed on this order. Try again.') }
        : i18n.t('Refresh the order and check its history before trying again.'))
    },
  }
}

export type OrderChanges = ReturnType<typeof useOrderChanges>
