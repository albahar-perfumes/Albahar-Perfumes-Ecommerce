import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { useAuth } from '../../contexts/AuthContext'
import { Button } from '../../components/Button'
import { InvoiceActions } from './InvoiceActions'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Input } from '../../components/Input'
import { formatAddress } from '../../lib/formatAddress'
import { formatKWD } from '../../lib/pricing'
import { deliveryLabel } from '../../lib/orderLabels'
import { BRANCH_KEYS } from '../../lib/config'
import { can as hasPermission, type AdminOrder, type Permission } from '../../lib/types'
import { OrderHistory } from './OrderHistory'
import { OrderActions } from './OrderActions'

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

interface OrderCardProps {
  order: AdminOrder
  selection?: { checked: boolean; disabled: boolean; toggle: () => void }
  locale: string
  actions: {
    refresh: () => void
    reload: (message?: string) => void
    done: (message: string, payment: AdminOrder['payment_status']) => void
    onRefreshCourier: () => void
    onAdvance: (id: number, status: string) => void
    onCancel: (id: number) => void
    onMarkPaid: (id: number) => void
    onDispatch: (id: number, branch: string) => void
    onCheck: (id: number, code: string) => void
    onAbsent: (id: number, reference: string, note: string) => void
  }
  statusLabel: (s: string) => string
  nextOrderStatus: (s: string) => string | null
  branchDisplayName: (key: string) => string
  branch: string
  setBranch: (branch: string) => void
  courierBusy: boolean
  cancellingOrderId: number | null
  dispatchError: Record<number, string>
  result?: OrderResult
}

export function OrderCard({
  order, selection, locale, actions, statusLabel, nextOrderStatus, branchDisplayName, branch, setBranch,
  courierBusy, cancellingOrderId, dispatchError, result,
}: OrderCardProps) {
  const { user } = useAuth()
  const { i18n } = useLingui()
  const [code, setCode] = useState('')
  const [note, setNote] = useState('')
  const [confirmAbsent, setConfirmAbsent] = useState(false)
  const can = (permission: Permission) => hasPermission(user, permission)
  const pack = can('pack_and_book_courier')
  const cash = order.payment_method === 'cash_on_delivery'
  const { id, status, delivery_status: delivery, delivery_id: courier, payment_status: payment } = order
  const busy = courierBusy || cancellingOrderId === id
  const reference = order.booking_reference ?? `ALB-${id}`
  const closed = !courier || delivery === 'failed' || delivery === 'canceled'
  const next = nextOrderStatus(status)
  const canCheck = pack && !closed && ['confirmed', 'packed', 'dispatched'].includes(status)
  const resultText = useRef<HTMLParagraphElement>(null)
  const message = result?.text
  useEffect(() => {
    // A delivered order loses its check button, and keyboard focus with it.
    if (message && !canCheck && document.activeElement === document.body) resultText.current?.focus()
  }, [message, canCheck])
  const address = typeof order.shipping_address === 'string' ? JSON.parse(order.shipping_address) : order.shipping_address
  return (
    <article className="border-t border-border py-6 grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <section className="min-w-0 space-y-4">
        <div>
          <div className="flex items-baseline flex-wrap justify-between gap-2">
            <h2 className="text-xl font-display">{i18n.t('Order')} <bdi>#{id}</bdi></h2>
            <bdi>{formatKWD(order.total)}</bdi>
          </div>
          <p className="text-sm mt-1">{locale === 'ar' ? order.user_name_ar : order.user_name_en} <bdi>{order.user_email}</bdi></p>
          <p className="text-sm text-ink-muted">{new Date(order.created_at + 'Z').toLocaleString(locale === 'ar' ? 'ar-KW' : 'en-KW', { timeZone: 'Asia/Kuwait' })}</p>
        </div>
        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm [&_dt]:text-ink-muted [&_dd]:text-base">
          <div><dt>{i18n.t('Fulfilment')}</dt><dd className="text-primary-text">{statusLabel(status)}</dd></div>
          <div><dt>{i18n.t('Payment')}</dt><dd>{statusLabel(payment)}</dd></div>
          {order.discount_code && <div><dt>{i18n.t('Discount code')}</dt><dd><bdi>{order.discount_code}</bdi> · <bdi>{formatKWD(order.discount)}</bdi></dd></div>}
          {order.partner_name && <div><dt>{i18n.t('Partner')}</dt><dd><bdi>{order.partner_name}</bdi></dd></div>}
          <div><dt>{i18n.t('Order source')}</dt><dd><bdi>{order.utm_source || i18n.t('No source')}</bdi></dd></div>
          {order.utm_medium && <div><dt>{i18n.t('Medium')}</dt><dd><bdi>{order.utm_medium}</bdi></dd></div>}
          {order.utm_campaign && <div><dt>{i18n.t('Campaign')}</dt><dd><bdi>{order.utm_campaign}</bdi></dd></div>}
          <div><dt>{i18n.t('Payment method')}</dt><dd>{cash ? i18n.t('Cash on delivery') : i18n.t('Online')}</dd></div>
          {cash && order.settlement_status && <div><dt>{i18n.t('Settlement')}</dt><dd>
            <span>{statusLabel(order.settlement_status)}</span> <bdi>{order.settlement_received_on}</bdi>
          </dd></div>}
          <div><dt>{i18n.t('Delivery Status')}</dt><dd>{courier === 'reserving' ? i18n.t('Checking booking') : courier ? deliveryLabel(delivery) : i18n.t('Not booked')}</dd></div>
        </dl>
        {selection && <label className="inline-flex min-h-11 items-center gap-2 text-sm cursor-pointer">
          <input type="checkbox" className="size-5 accent-primary" checked={selection.checked} disabled={selection.disabled} onChange={selection.toggle} />
          {i18n.t('Select for settlement')} <bdi>#{id}</bdi>
        </label>}
        {payment === 'paid' && ['cancelled', 'placed'].includes(status) && <p className="text-primary-text font-semibold">{i18n.t('Payment received. Review this order for a refund.')}</p>}
        <div className="border-t border-border pt-3 text-sm space-y-1">
          {order.items?.map(item => (
            <p key={item.id}>{locale === 'ar' ? item.product_name_ar : item.product_name_en} {' '}
              {locale === 'ar' ? item.variant_name_ar : item.variant_name_en} × {item.quantity} @ {formatKWD(item.unit_price)}</p>
          ))}
          {address && <p className="text-ink-muted">{formatAddress(address, i18n.t('Blk'), i18n.t('Bldg'))}</p>}
          {order.user_phone && <bdi>{order.user_phone}</bdi>}
        </div>
        {can('view_orders') && <InvoiceActions id={id} hasPhone={!!order.user_phone} refresh={actions.refresh} />}
        {pack && status === 'confirmed' && (payment === 'paid' || (cash && payment === 'pending')) && order.upi_status !== 'refund_pending' && closed && (
          <div className="flex gap-2 items-end flex-wrap">
            <label className="text-sm flex-1 min-w-36">{i18n.t('Pickup')}
              <select value={branch} onChange={e => setBranch(e.target.value)} disabled={busy} className="block w-full min-h-12 mt-1 p-2 rounded-sm border border-border bg-surface-raised">
                <option value="">{i18n.t('Select branch')}</option>
                {BRANCH_KEYS.map(key => <option key={key} value={key}>{branchDisplayName(key)}</option>)}
              </select>
            </label>
            <Button className="max-w-full disabled:opacity-60" onClick={() => actions.onDispatch(id, branch)} disabled={busy || !branch}>
              {courierBusy ? i18n.t('Booking courier...') : i18n.t('Packed, book courier')}
            </Button>
          </div>
        )}
        {courier === 'reserving' ? (
          <div className="space-y-2">
            <p>{i18n.t('Booking unconfirmed. Check with Armada before requesting another driver.')}</p>
            <p>{i18n.t('Booking reference')}: <bdi>{reference}</bdi></p>
            {pack && <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); actions.onCheck(id, code.trim()) }}>
              <label>{i18n.t('Armada delivery code')}<Input dir="ltr" value={code} onChange={e => setCode(e.target.value)} required /></label>
              <Button variant="secondary" disabled={busy || !code.trim()}>{i18n.t('Check booking')}</Button>
            </form>}
            {pack && delivery === 'booking_unknown' && <details>
              <summary className="cursor-pointer min-h-11 py-2">{i18n.t('Armada confirmed there is no booking')}</summary>
              <label>{i18n.t('How did Armada confirm this?')}<Input maxLength={500} disabled={busy} value={note} onChange={e => setNote(e.target.value)} /></label>
              <Button className="mt-2" variant="secondary" disabled={busy || !note.trim()} onClick={() => setConfirmAbsent(true)}>{i18n.t('Release booking hold')}</Button>
              {confirmAbsent && <ConfirmDialog
                message={i18n.t('Did Armada confirm that no driver was booked for {reference}? Releasing the hold allows a new booking.', { reference })}
                onCancel={() => setConfirmAbsent(false)}
                onConfirm={() => { setConfirmAbsent(false); actions.onAbsent(id, reference, note.trim()) }} />}
            </details>}
          </div>
        ) : courier && (
          <div className="text-sm flex flex-wrap gap-3 items-center [&_a]:inline-flex [&_a]:items-center [&_a]:min-h-11">
            <bdi>{courier}</bdi>
            {order.delivery_branch && <span>{branchDisplayName(order.delivery_branch)}</span>}
            {order.delivery_fee != null && <span>{i18n.t('Fee')}: {formatKWD(order.delivery_fee)}</span>}
            {order.delivery_tracking_url && <a href={order.delivery_tracking_url} target="_blank" rel="noreferrer" className="underline text-primary-text">{i18n.t('Tracking')}</a>}
            {canCheck && <div className="basis-full space-y-2">
              <p className="text-ink-muted">{i18n.t('Check with Armada for the latest delivery status on this booking.')}</p>
              <Button variant="secondary" className="aria-disabled:opacity-60" aria-disabled={busy} onClick={() => { if (!busy) actions.onRefreshCourier() }}>{i18n.t('Check with Armada')}</Button>
            </div>}
          </div>
        )}
        <p ref={result?.failed ? undefined : resultText} role="status" tabIndex={-1} className="text-sm empty:sr-only">{!result?.failed && result?.text}</p>
        {result?.failed && <p ref={resultText} role="alert" tabIndex={-1} className="text-sm text-destructive">{result.text}</p>}
        {dispatchError[id] && <p role="alert" className="text-sm text-destructive">{dispatchError[id]}</p>}
        <div className="flex flex-wrap gap-4 text-sm empty:hidden [&_button]:min-h-11">
          {pack && next && closed && (status !== 'placed' || !order.upi_status) && (
            <Button onClick={() => actions.onAdvance(id, status)} variant="ghost">
              {status === 'delivery_failed' ? i18n.t('Return to confirmed') : status === 'placed' ? i18n.t('Confirm') : statusLabel(next)}
            </Button>
          )}
          {can('cancel_orders') && ['placed', 'confirmed', 'packed', 'delivery_failed'].includes(status) && courier !== 'reserving' && delivery !== 'retrying' && (
            <Button onClick={() => actions.onCancel(id)} variant="ghost" disabled={busy || cancellingOrderId !== null}>
              {cancellingOrderId === id ? i18n.t('Cancelling...') : i18n.t('Cancel')}
            </Button>
          )}
          {can('record_payments_and_refunds') && !cash && !order.upi_status && status !== 'cancelled' && payment === 'pending' && (
            <Button onClick={() => actions.onMarkPaid(id)} variant="ghost">{i18n.t('Mark Paid')}</Button>
          )}
        </div>
        <OrderActions order={order} locale={locale} pack={!!pack} payments={!!can('record_payments_and_refunds')}
          reload={actions.reload} done={actions.done} branchName={branchDisplayName} />
      </section>
      <OrderHistory order={order} locale={locale} branchName={branchDisplayName} />
    </article>
  )
}
