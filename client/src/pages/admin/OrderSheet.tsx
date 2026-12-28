import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Input } from '../../components/Input'
import { Sheet } from '../../components/Sheet'
import { ShopIcon } from '../../components/shop/ShopIcon'
import { focusInView } from '../../lib/focusInView'
import { formatAddress } from '../../lib/formatAddress'
import { getFirstImage } from '../../lib/images'
import { branchLabel, courierLabel, orderTime, paymentLabel, settlementLabel, statusLabel, statusTone, stepLabel } from '../../lib/orderLabels'
import { mainStep, orderSteps, type OrderForm, type OrderStep } from '../../lib/orderSteps'
import { orderPermissionLabel } from '../../lib/permissionLabels'
import { formatKWD, lineFils } from '../../lib/pricing'
import type { AdminOrder, Permission } from '../../lib/types'
import { InvoiceActions } from './InvoiceActions'
import { OrderForms } from './OrderForms'
import { OrderHistory } from './OrderHistory'
import { ResultText } from './OrderRow'
import { useDraft } from './useDraft'
import type { OrderChanges, OrderResult } from './useOrderChanges'

interface OrderSheetProps {
  order: AdminOrder
  locale: string
  can: (permission: Permission) => boolean
  form?: OrderForm
  closeForm: () => void
  act: (step: OrderStep) => void
  changes: OrderChanges
  busy: boolean
  result?: OrderResult
  /** The last read failed, so these details may be old. */
  outdated: boolean
  refresh: () => void
  onClose: () => void
}

const title = 'font-semibold mb-1'

export function OrderSheet({ order, locale, can, form, closeForm, act, changes, busy, result, outdated, refresh, onClose }: OrderSheetProps) {
  const { i18n } = useLingui()
  const { id, status, payment_status: payment, delivery_id: courier } = order
  const steps = orderSteps(order)
  const names = Object.keys(steps) as OrderStep[]
  const allowed = (step: OrderStep) => { const permission = steps[step]; return !!permission && can(permission) }
  const first = mainStep(order, steps, can)
  const other = names.filter(step => step !== first && step !== 'booking' && allowed(step))
  const locked = [...new Set(Object.values(steps))].filter(permission => !can(permission))
  const shownForm = form && allowed(form) ? form : undefined
  const address = typeof order.shipping_address === 'string' ? JSON.parse(order.shipping_address) : order.shipping_address
  const name = locale === 'ar' ? order.user_name_ar : order.user_name_en
  // The order stays busy until it is read again. When that read fails, the change itself has ended.
  useDraft(changes.saving(id) || (busy && !outdated) ? 'saving' : !!result?.failed && 'failed')

  const content = useRef<HTMLDivElement>(null)
  const previousForm = useRef<OrderForm>(undefined)
  const focus = (...targets: string[]) => {
    const sheet = content.current?.closest('dialog')
    focusInView(targets.map(target => sheet?.querySelector<HTMLElement>(target)).find(element => element))
  }
  useEffect(() => {
    if (shownForm) focus('[data-form-title]')
    else if (previousForm.current) focus('[data-result] :is([role=status], [role=alert]):not(:empty)', `[data-step=${previousForm.current}]`, 'h2')
    previousForm.current = shownForm
  }, [shownForm])
  useEffect(() => {
    // A finished change can remove the focused control. Keep keyboard focus inside the order.
    if (document.activeElement === document.body) focus('[data-result] :is([role=status], [role=alert]):not(:empty)', 'h2')
  }, [order, result, outdated])

  return (
    <Sheet title={<>{i18n.t('Order')} <bdi>#{id}</bdi></>} onClose={onClose} onBack={form ? closeForm : onClose}>
      <div ref={content} className="space-y-5">
        {outdated && <div role="alert" className="flex flex-wrap items-center gap-x-4 bg-surface px-3 text-sm text-destructive">
          <p className="flex-1 min-w-40 py-2">{i18n.t('Order details may be out of date. Select Retry to refresh them.')}</p>
          <Button type="button" variant="ghost" className="min-h-11 underline" onClick={refresh}>{i18n.t('Retry')}</Button>
        </div>}
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(7rem,100%),1fr))] gap-x-3 gap-y-2 text-sm [&_dt]:text-ink-muted [&_dd]:font-semibold">
          <div><dt>{i18n.t('Fulfilment')}</dt><dd className={statusTone(status)}>{statusLabel(status)}</dd></div>
          <div><dt>{i18n.t('Payment')}</dt><dd>{paymentLabel(order)}</dd></div>
          <div><dt>{i18n.t('Delivery')}</dt><dd className={order.delivery_status === 'failed' ? 'text-destructive' : ''}>{courierLabel(order)}</dd></div>
          {order.settlement_status && <div><dt>{i18n.t('Settlement')}</dt><dd>{settlementLabel(order.settlement_status)} <bdi>{order.settlement_received_on}</bdi></dd></div>}
        </dl>
        {payment === 'paid' && ['cancelled', 'placed'].includes(status) && <p className="text-primary-text font-semibold">{i18n.t('Payment received. Review this order for a refund.')}</p>}

        {!shownForm && <div data-result><ResultText result={result} /></div>}
        {form && !shownForm && !busy && !result && <p role="status" className="text-sm">{i18n.t('This order changed, so you can no longer do that. Check its current details.')}</p>}
        {/* A reason for a cash correction must not be sent with the opposite change. Other forms stay as staff opened them. */}
        {shownForm ? <OrderForms key={shownForm === 'cash' ? `cash ${payment}` : shownForm} order={order} locale={locale} form={shownForm} changes={changes} busy={busy}
          error={result?.failed ? result.text : ''} close={closeForm} /> : <>
          {(first && first !== 'booking' || other.length > 0) && <div className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-2">
            {[...(first && first !== 'booking' ? [first] : []), ...other].map(step => <button key={step} type="button" data-step={step} aria-disabled={busy}
              onClick={() => { if (!busy) act(step) }}
              className={`min-h-12 px-3 py-2 font-semibold leading-snug cursor-pointer aria-disabled:opacity-60 motion-safe:active:scale-[0.98] ${
                step === first ? 'col-span-full bg-primary-button text-white' : step === 'cancel' ? 'border border-destructive text-destructive' : 'border border-ink-muted bg-surface-raised'}`}>
              {stepLabel(step, order)}
            </button>)}
          </div>}
          {locked.length > 0 && <ul className="space-y-2">
            {locked.map(permission => <li key={permission} className="flex items-start gap-3 bg-surface px-3 py-2.5 text-sm">
              <ShopIcon name="lock" />
              <p className="min-w-0"><span className="block font-semibold">{names.filter(step => steps[step] === permission).map(step => stepLabel(step, order)).join(locale === 'ar' ? '، ' : ', ')}</span>
                {i18n.t('Ask the owner for the "{permission}" permission.', { permission: orderPermissionLabel(permission) })}</p>
            </li>)}
          </ul>}
        </>}

        {/* A code or note is about one booking. Never carry it over to the next one. */}
        {courier && <Courier key={order.booking_reference} order={order} changes={changes} busy={busy} allowed={can('pack_and_book_courier')} />}

        <section className="border-t border-border pt-4">
          <div className="flex items-center gap-1">
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-lg">{name}</h3>
              {order.user_phone && <bdi dir="ltr" className="block text-sm">{order.contact_phone ?? order.user_phone}</bdi>}
            </div>
            {order.contact_phone && <>
              <a href={`tel:${order.contact_phone}`} aria-label={i18n.t('Call customer')} className="grid place-items-center size-11 flex-none"><ShopIcon name="call" /></a>
              <a href={`https://wa.me/${order.contact_phone.slice(1)}`} target="_blank" rel="noopener noreferrer" aria-label={i18n.t('Message customer on WhatsApp')} className="grid place-items-center size-11 flex-none"><ShopIcon name="chat" /></a>
            </>}
          </div>
          {address && <p className="text-sm text-ink-muted">{formatAddress(address, i18n.t('Blk'), i18n.t('Bldg'))}</p>}
          <CashBlock key={`${order.history?.[0]?.id} ${order.user_phone}`} order={order} changes={changes} busy={busy} can={can} />
        </section>

        <section>
          <ul>{order.items?.map(item => {
            const image = getFirstImage(item.product_images ?? null)
            return <li key={item.id} className="flex items-center gap-3 py-2">
              {image ? <img src={image} alt="" loading="lazy" className="size-13 flex-none object-cover bg-surface" /> : <span className="size-13 flex-none bg-surface" />}
              <span className="flex-1 min-w-0"><span className="block font-semibold">{locale === 'ar' ? item.product_name_ar : item.product_name_en}</span>
                <span className="text-sm text-ink-muted">{locale === 'ar' ? item.variant_name_ar : item.variant_name_en} × <bdi>{item.quantity}</bdi></span></span>
              <bdi className="text-sm">{formatKWD(lineFils(item.unit_price, item.quantity) / 1000)}</bdi>
            </li>
          })}</ul>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm [&_dt]:text-ink-muted [&_dd]:text-end">
            {order.discount > 0 && <><dt>{i18n.t('Discount')} <bdi>{order.discount_code}</bdi></dt><dd><bdi>-{formatKWD(order.discount)}</bdi></dd></>}
            {order.shipping_fee != null && <><dt>{i18n.t('Delivery')}</dt><dd><bdi>{formatKWD(order.shipping_fee)}</bdi></dd></>}
            <dt className="text-base font-semibold text-ink!">{i18n.t('Total')}</dt><dd className="text-base font-semibold"><bdi>{formatKWD(order.total)}</bdi></dd>
          </dl>
          {order.notes && <p className="mt-3 text-sm" dir="auto">{order.notes}</p>}
        </section>

        {can('view_orders') && <InvoiceActions key={order.user_phone} id={id} hasPhone={!!order.user_phone} refresh={refresh} />}

        <section className="border-t border-border pt-4 text-sm">
          <h3 className={title}>{i18n.t('Order details')}</h3>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 [&_dt]:text-ink-muted">
            <dt>{i18n.t('Order date')}</dt><dd>{orderTime(order.created_at, locale, true)}</dd>
            <dt>{i18n.t('Email')}</dt><dd><bdi>{order.user_email}</bdi></dd>
            {order.partner_name && <><dt>{i18n.t('Partner')}</dt><dd><bdi>{order.partner_name}</bdi></dd></>}
            <dt>{i18n.t('Order source')}</dt><dd><bdi>{order.utm_source || i18n.t('No source')}</bdi></dd>
            {order.utm_medium && <><dt>{i18n.t('Medium')}</dt><dd><bdi>{order.utm_medium}</bdi></dd></>}
            {order.utm_campaign && <><dt>{i18n.t('Campaign')}</dt><dd><bdi>{order.utm_campaign}</bdi></dd></>}
          </dl>
        </section>
        <OrderHistory order={order} locale={locale} branchName={branchLabel} />
      </div>
    </Sheet>
  )
}

function Courier({ order, changes, busy, allowed }: { order: AdminOrder; changes: OrderChanges; busy: boolean; allowed: boolean }) {
  const { i18n } = useLingui()
  const [code, setCode] = useState('')
  const [note, setNote] = useState('')
  const [confirm, setConfirm] = useState(false)
  const reference = order.booking_reference ?? `ALB-${order.id}`
  const typed = code.trim() || (order.delivery_status === 'booking_unknown' && note.trim())
  useDraft(allowed && order.delivery_id === 'reserving' && !!typed && 'unsaved')
  return <section className="border-t border-border pt-4 text-sm space-y-2">
    <h3 className={title}>{i18n.t('Courier booking')}</h3>
    {order.delivery_id !== 'reserving' ? <div className="flex flex-wrap items-center gap-x-3">
      <bdi>{order.delivery_id}</bdi>
      {order.delivery_branch && <span>{branchLabel(order.delivery_branch)}</span>}
      {order.delivery_fee != null && <span>{i18n.t('Fee')}: <bdi>{formatKWD(order.delivery_fee)}</bdi></span>}
      {order.delivery_tracking_url && <a href={order.delivery_tracking_url} target="_blank" rel="noreferrer" className="inline-flex items-center min-h-11 underline text-primary-text">{i18n.t('Tracking')}</a>}
      {allowed && orderSteps(order).check && <p className="basis-full text-ink-muted">{i18n.t('Check with Armada for the latest delivery status on this booking.')}</p>}
    </div> : <>
      <p>{i18n.t('Booking unconfirmed. Check with Armada before requesting another driver.')}</p>
      <p>{i18n.t('Booking reference')}: <bdi>{reference}</bdi></p>
      {allowed && <form className="grid gap-2" onSubmit={e => { e.preventDefault(); void changes.checkBooking(order, code.trim()) }}>
        <label>{i18n.t('Armada delivery code')}<Input dir="ltr" className="mt-1 min-h-12" value={code} onChange={e => setCode(e.target.value)} required /></label>
        <Button variant="secondary" className="disabled:opacity-60" disabled={busy || !code.trim()}>{i18n.t('Check booking')}</Button>
      </form>}
      {allowed && order.delivery_status === 'booking_unknown' && <details>
        <summary className="cursor-pointer min-h-11 py-3">{i18n.t('Armada confirmed there is no booking')}</summary>
        <label>{i18n.t('How did Armada confirm this?')}<Input className="mt-1 min-h-12" maxLength={500} disabled={busy} value={note} onChange={e => setNote(e.target.value)} /></label>
        <Button className="mt-2 disabled:opacity-60" variant="secondary" disabled={busy || !note.trim()} onClick={() => setConfirm(true)}>{i18n.t('Release booking hold')}</Button>
        {confirm && <ConfirmDialog
          message={i18n.t('Did Armada confirm that no driver was booked for {reference}? Releasing the hold allows a new booking.', { reference })}
          onCancel={() => setConfirm(false)}
          onConfirm={() => { setConfirm(false); void changes.releaseBooking(order, reference, note.trim()) }} />}
      </details>}
    </>}
  </section>
}

/** Two refused deliveries block cash on delivery for a phone number. A question about one delivery or number must not outlive it. */
function CashBlock({ order, changes, busy, can }: { order: AdminOrder; changes: OrderChanges; busy: boolean; can: (permission: Permission) => boolean }) {
  const { i18n } = useLingui()
  const [confirm, setConfirm] = useState<'refusal' | 'clear-cash-block'>()
  const refused = order.history?.find(h => ['delivery_failed', 'refused'].includes(h.new_value))?.new_value === 'refused'
  const allowed = { refusal: can('pack_and_book_courier') && order.status === 'delivery_failed' && !refused && !!order.user_phone,
    'clear-cash-block': !!order.cash_blocked && can('record_payments_and_refunds') }
  return <div className="flex flex-wrap items-center gap-x-4 text-sm empty:hidden">
    {allowed.refusal && (
      <Button variant="ghost" className="min-h-11 underline disabled:opacity-60" disabled={busy} onClick={() => setConfirm('refusal')}>{i18n.t('Mark as refused')}</Button>
    )}
    {order.cash_blocked && <>
      <span className="py-2">{i18n.t('Cash on delivery blocked')}</span>
      {allowed['clear-cash-block'] && <Button variant="ghost" className="min-h-11 underline disabled:opacity-60" disabled={busy} onClick={() => setConfirm('clear-cash-block')}>{i18n.t('Restore cash on delivery')}</Button>}
    </>}
    {confirm && allowed[confirm] && <ConfirmDialog onCancel={() => setConfirm(undefined)}
      message={confirm === 'refusal' ? i18n.t('Did the customer refuse delivery? Two refusals block cash on delivery for this number.')
        : i18n.t('Restore cash on delivery for {phone}?', { phone: order.user_phone })}
      onConfirm={() => { setConfirm(undefined); void changes.act(order, confirm === 'refusal' ? { action: confirm } : { action: confirm, phone: order.user_phone }) }} />}
  </div>
}
