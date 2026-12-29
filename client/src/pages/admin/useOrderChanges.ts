import { useEffect, useRef, useState } from 'react'
import { i18n } from '@lingui/core'
import { checkDelivery, confirmBookingAbsent, dispatchDelivery, HttpError, markOrderPaid, refreshDelivery, updateOrderStatus } from '../../lib/api'
import { courierEvent, receiveSettlements, submitOrderAction } from '../../lib/api/admin'
import { branchLabel, deliveryLabel, statusLabel } from '../../lib/orderLabels'
import { nextStatus, stepError } from '../../lib/orderSteps'
import type { AdminOrder } from '../../lib/types'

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
      // Each read drops the results it contradicts. A change can remove its order from the list, so the first read
      // after a success also keeps the result of an order that is no longer listed. A failure stays until staff act.
      setResults(previous => Object.fromEntries(Object.entries(previous).flatMap(([id, result]) => {
        if (result && started <= (result.after ?? 0)) return [[id, result]]
        const now = orders.find(o => o.id === Number(id))
        const keep = result && (now ? result.agrees(now) : result.failed || !result.read)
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
      return code(error) === 'STALE_ORDER' || !(keepForm ?? (error instanceof HttpError && error.status < 500))
    } finally {
      pendingWrites.delete(id)
      finish(id)
    }
  }

  const becomes = (status: string, text: string) => () => ({ text, agrees: (now: AdminOrder) => now.status === status })
  const code = (error: unknown) => error instanceof Error ? error.message : ''
  const updateFailed = (error: unknown) => code(error) === 'STALE_ORDER' ? stepError('STALE_ORDER') : i18n.t('Update failed')

  return {
    busy, results, startRead, latest, refresh,
    /** Drops the results that staff have seen. A failure stays until the orders have been read after it. */
    clear: (id?: number) => setResults(previous => Object.fromEntries(Object.entries(previous).filter(([key, result]) =>
      (id !== undefined && Number(key) !== id) || (result?.failed && !result.read)))),

    book: (order: AdminOrder, branch: string, refused: () => void) => write(order, () => dispatchDelivery(order, branch), answer => {
      // This booking can fail, and a colleague can book another courier, before its answer arrives.
      const agrees = (now: AdminOrder) => now.status === 'packed' && now.delivery_id === answer.code
      const now = latest.current.find(o => o.id === order.id)
      if (now && courierEvent(now) !== courierEvent(order) && !agrees(now)) return
      return { text: i18n.t('Courier booked for order {id} from {branch}.', { id: order.id, branch: branchLabel(branch) }), agrees }
    }, error => {
      if (error instanceof HttpError && error.status === 502) refused()
      return code(error) === 'STALE_ORDER' ? stepError('STALE_ORDER') : code(error) || i18n.t('Dispatch failed')
    // The form goes away by itself once the order has a booking. Until then, keep the branch staff chose.
    }, true),

    advance: (order: AdminOrder) => {
      const status = nextStatus(order.status)
      return write(order, () => updateOrderStatus(order, status), becomes(status, order.status === 'delivery_failed'
        ? i18n.t('Order {id} is ready to pack again.', { id: order.id })
        : i18n.t('Order {id} is now "{status}".', { id: order.id, status: statusLabel(status) })), updateFailed)
    },

    cancel: (order: AdminOrder) => write(order, () => updateOrderStatus(order, 'cancelled'),
      becomes('cancelled', i18n.t('Order {id} is cancelled.', { id: order.id })),
      error => error instanceof HttpError && error.status === 502 ? error.message : updateFailed(error)),

    markPaid: (order: AdminOrder) => write(order, () => markOrderPaid(order.id), () => ({
      text: i18n.t('Payment status for order {id} is now Paid.', { id: order.id }), agrees: now => now.payment_status === 'paid',
    }), updateFailed),

    settle: (order: AdminOrder, date: string) => write(order, () => receiveSettlements([order.id], date),
      () => ({ text: i18n.t('Settlement recorded.'), agrees: now => now.settlement_status === 'received' }),
      () => i18n.t('Could not confirm the settlement. Check the orders before trying again.')),

    checkBooking: (order: AdminOrder, reference: string) => write(order, () => checkDelivery(order.id, reference), () => undefined,
      () => i18n.t('Could not confirm this booking with Armada.')),

    releaseBooking: (order: AdminOrder, reference: string, note: string) => write(order, () => confirmBookingAbsent(order.id, reference, note),
      () => undefined, () => i18n.t('Could not confirm this booking with Armada.')),

    act: (order: AdminOrder, request: Parameters<typeof submitOrderAction>[1]) => write(order, () => submitOrderAction(order, request), () => {
      if (request.action === 'cash-payment') {
        return { agrees: now => now.payment_status === request.payment_status,
          text: request.payment_status === 'paid' ? i18n.t('Payment status for order {id} is now Paid.', { id: order.id })
            : i18n.t('Payment status for order {id} is now Pending.', { id: order.id }) }
      }
      if (request.action === 'returns') return { text: i18n.t('Return recorded.'), agrees: () => true }
      if (request.action === 'refunds') return { text: i18n.t('Refund recorded.'), agrees: () => true }
    // A lost response can still leave a pending refund that needs a status check.
    }, error => request.action === 'gateway' ? i18n.t('Refund unconfirmed. Check uPayments before trying again.') : stepError(code(error)),
    // A refund that uPayments rejects is still in the history, so the form no longer matches the order.
    request.action === 'gateway' ? false : undefined),

    checkCourier: (order: AdminOrder) => {
      const { id } = order
      const shows = (...statuses: (string | undefined)[]) => (now: AdminOrder) =>
        now.booking_reference === order.booking_reference && statuses.includes(now.delivery_status)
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
