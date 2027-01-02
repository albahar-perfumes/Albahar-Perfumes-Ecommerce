import { useState, type ReactNode } from 'react'
import { useLingui } from '@lingui/react'
import { cancelUnknown } from '../../../../server/lib/destinations'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Input } from '../../components/Input'
import { countryAbroad, countryName } from '../../lib/abroad'
import { BRANCH_KEYS } from '../../lib/config'
import { branchLabel, refundMethods } from '../../lib/orderLabels'
import { returnable, type OrderForm } from '../../lib/orderSteps'
import { formatKWD } from '../../lib/pricing'
import type { AdminOrder, RefundMethod } from '../../lib/types'
import type { OrderChanges } from './useOrderChanges'

interface Props {
  order: AdminOrder
  locale: string
  form: OrderForm
  changes: OrderChanges
  busy: boolean
  error: string
  close: () => void
}

const kuwaitDate = (date: Date) => date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Kuwait' })
const dayOf = (order: AdminOrder) => kuwaitDate(new Date(order.created_at.replace(' ', 'T') + 'Z'))
const select = 'block w-full min-h-12 mt-1 p-2 border border-ink-muted bg-bg'

/** The date a transfer arrived. It cannot be before the newest order it pays for. */
export function ReceivedDate({ orders, saving = false }: { orders: AdminOrder[]; saving?: boolean }) {
  const { i18n } = useLingui()
  const [date, setDate] = useState('')
  return <label className="block min-w-0 max-w-full">{i18n.t('Received date')}
    <input className="block w-full max-w-full min-h-12 mt-1 p-2 border border-ink-muted bg-bg" type="date" name="date" required
      // Firefox drops keyboard focus when a date field becomes read-only, so ignore edits while saving instead.
      value={date} onChange={e => { if (!saving) setDate(e.target.value) }}
      min={orders.map(dayOf).sort().at(-1)} max={kuwaitDate(new Date())} />
  </label>
}

function Branches({ legend }: { legend: string }) {
  return <fieldset className="grid gap-2">
    <legend className="mb-2">{legend}</legend>
    {BRANCH_KEYS.map(key => <label key={key} className="flex items-center gap-3 min-h-12 px-3 py-2 border border-border bg-bg cursor-pointer has-checked:border-primary has-checked:ring-1 has-checked:ring-primary">
      <input type="radio" name="branch" value={key} required className="size-5 flex-none" />{branchLabel(key)}
    </label>)}
  </fieldset>
}

export function OrderForms({ order, locale, form, changes, busy, error, close }: Props) {
  const { i18n } = useLingui()
  const [quantities, setQuantities] = useState<Record<number, string>>({})
  const [method, setMethod] = useState<RefundMethod | 'gateway' | ''>('')
  const [confirm, setConfirm] = useState<{ amount: number; note: string }>()
  const [missing, setMissing] = useState('')
  // A refresh can bring a colleague's refund or courier booking while this form is open. Sending the order as staff first saw it lets the server refuse.
  const [opened, setOpened] = useState(order)
  const { id, history = [], payment_method: payment } = order
  const amount = formatKWD(order.total)
  const abroad = countryAbroad(order)

  async function save(write: Promise<boolean>) {
    setMissing('')
    if (await write) close()
  }
  function body(title: string, action: string | null, submit: (data: FormData) => void, children: ReactNode, danger = false) {
    return <form className="grid gap-3 bg-surface p-3 text-sm" onSubmit={event => {
      event.preventDefault()
      if (!busy) submit(new FormData(event.currentTarget))
    }}>
      <h3 data-form-title tabIndex={-1} className="text-base font-semibold outline-none">{title}</h3>
      {children}
      {(missing || error) && <p role="alert" className="font-semibold text-destructive">{missing || error}</p>}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(8rem,100%),1fr))] gap-2 mt-1 [&>button]:min-h-12 [&>button]:px-3 [&>button]:py-2 [&>button]:font-semibold [&>button]:leading-snug [&>button]:cursor-pointer">
        <button type="button" className="border border-ink-muted bg-bg" onClick={close}>{i18n.t('Go back')}</button>
        {action && <button aria-disabled={busy} className={`aria-disabled:opacity-60 ${danger ? 'bg-destructive text-white dark:text-black' : 'bg-primary-button text-white'}`}>{action}</button>}
      </div>
    </form>
  }

  if (form === 'pack') return body(i18n.t('Book a courier'), busy ? i18n.t('Booking courier...') : i18n.t('Book courier'),
    data => void save(changes.book(opened, abroad ? null : String(data.get('branch')),
      // The courier refused this attempt, and staff can see why. Booking again is the next attempt.
      () => setOpened({ ...opened, delivery_retry_attempt: (opened.delivery_retry_attempt ?? 0) + 1 }))), abroad ? <>
      <p>{i18n.t('Pack N Move ships this order to {country}.', { country: countryName(abroad) })}</p>
      <p>{i18n.t('After you book, print the shipping label and the commercial invoice and attach them to the parcel.')}</p>
    </> : <>
      <Branches legend={i18n.t('Which branch should the courier collect from?')} />
      <p>{payment === 'cash_on_delivery' ? i18n.t('The driver collects {amount} in cash.', { amount }) : i18n.t('The order is paid. The driver collects nothing.')}</p>
    </>)

  if (form === 'cancel') {
    const collected = history.some(h => h.field === 'fulfilment' && [h.new_value, h.old_value].includes('dispatched'))
    const refused = history.some(h => h.field === 'fulfilment' && h.new_value === 'refused')
    const booked = order.delivery_id && !['canceled', 'failed'].includes(String(order.delivery_status))
    return body(i18n.t('Cancel order {id}?', { id }), i18n.t('Cancel order'), () => void save(changes.cancel(opened)), <ul className="space-y-2">
      <li>{collected ? i18n.t('The courier collected the items. They will not go back into stock.')
        : refused ? i18n.t('Cancellation will not restock these items automatically. Check them at the branch before adjusting stock manually.')
        : i18n.t('The items go back into stock.')}</li>
      {order.delivery_status === cancelUnknown && <li>{i18n.t('Pack N Move did not answer the last cancellation. This asks again.')}</li>}
      {booked && <li>{abroad ? i18n.t('Pack N Move reviews every cancellation. Until it approves, the order stays open and its items stay out of stock.')
        : i18n.t('The Armada booking is cancelled.')}</li>}
      {order.payment_status === 'paid' && <li>{i18n.t('The customer has paid. Record the refund after you cancel.')}</li>}
      <li className="font-semibold text-destructive">{i18n.t('You cannot undo this.')}</li>
    </ul>, true)
  }

  if (form === 'markPaid') return body(i18n.t('Mark this order as paid?'), i18n.t('Mark Paid'), () => void save(changes.markPaid(order)),
    <p>{i18n.t('Confirm that the store received {amount}.', { amount })}</p>)

  if (form === 'settle') return body(i18n.t('Did {amount} arrive from Armada?', { amount }), i18n.t('Mark received'),
    data => void save(changes.settle(opened, String(data.get('date')))), <ReceivedDate orders={[order]} />)

  if (form === 'cash') {
    const paid = order.payment_status === 'paid'
    const refusal = order.payment_status === 'refunded' || history.some(h => ['refund', 'refund_pending', 'refund_confirmed'].includes(h.new_value))
      ? i18n.t('You cannot change the payment status because a refund has already been recorded for this order.')
      : order.settlement_status === 'received' ? i18n.t('You cannot change the payment status because the store has received the settlement for this order.') : ''
    return body(paid || refusal ? i18n.t('Cash not collected') : i18n.t('Cash collected'), refusal ? null : paid ? i18n.t('Set to Pending') : i18n.t('Set to Paid'), data => {
      const note = String(data.get('note')).trim()
      if (!note) return setMissing(i18n.t('Enter a reason for the change.'))
      void save(changes.act(opened, { action: 'cash-payment', payment_status: paid ? 'pending' : 'paid', note }))
    }, refusal ? <p>{refusal}</p> : <>
      <p>{paid
        ? i18n.t('If the driver did not collect {amount} in cash, change the payment status from Paid to Pending. The fulfilment status does not change.', { amount })
        : i18n.t('If the driver collected {amount} in cash, change the payment status from Pending to Paid. The fulfilment status does not change.', { amount })}</p>
      <label>{i18n.t('Reason for change')}<Input name="note" className="mt-1 min-h-12" required maxLength={500} dir="auto" /></label>
      <p className="text-ink-muted">{i18n.t('Your name and reason will appear in the order history.')}</p>
    </>)
  }

  if (form === 'return') {
    const remaining = returnable(order)
    const items = remaining.map(i => ({ item_id: i.id, quantity: Number(quantities[i.id]) })).filter(i => i.quantity > 0)
    const full = remaining.every(i => Number(quantities[i.id]) === i.left)
    return body(i18n.t('Record return'), full ? i18n.t('Return all remaining items') : i18n.t('Record partial return'), data => {
      if (!items.length) return setMissing(i18n.t('Enter the quantity of each item the customer returned.'))
      void save(changes.act(opened, { action: 'returns', branch: String(data.get('branch')), sealed: true,
        ...(abroad && { requested: String(data.get('requested')) }), ...(full ? { kind: 'full' } : { kind: 'partial', items }) }))
    }, <>
      {abroad && <label>{i18n.t('Date the customer asked for the return')}<Input name="requested" type="date" className="mt-1 min-h-12" required /></label>}
      <Branches legend={i18n.t('Return branch')} />
      {remaining.map(item => <label key={item.id} className="flex items-center justify-between gap-3">
        <span className="min-w-0">{locale === 'ar' ? item.product_name_ar : item.product_name_en} {' '}
          {locale === 'ar' ? item.variant_name_ar : item.variant_name_en} · {i18n.t('{count} remaining', { count: item.left })}</span>
        <Input className="max-w-24 min-h-12" type="number" inputMode="numeric" min={0} max={item.left} step={1} placeholder="0"
          value={quantities[item.id] ?? ''} onChange={e => setQuantities({ ...quantities, [item.id]: e.target.value })} />
      </label>)}
      <label className="flex gap-3 items-center min-h-11"><input type="checkbox" name="sealed" required className="size-5 flex-none" />{i18n.t('Received sealed at the branch')}</label>
    </>)
  }

  if (form === 'checkRefund') return body(i18n.t('Check uPayments refund'), i18n.t('Check refund'), data => {
    const reference = data.get('reference')
    void save(changes.act(opened, { action: 'check-refund', reference: reference ? String(reference).trim() : undefined }))
  }, history.some(h => h.needs_reference) && <label>{i18n.t('Refund order ID from uPayments')}<Input name="reference" className="mt-1 min-h-12" dir="ltr" required maxLength={255} /></label>)

  const balance = (order.refundable_fils ?? 0) / 1000
  const gateway = method === 'gateway'
  return <>
    {body(i18n.t('Record refund'), gateway ? i18n.t('Send through uPayments') : i18n.t('Record completed refund'), data => {
      const refund = Number(data.get('amount'))
      const note = String(data.get('note')).trim()
      if (!note) return setMissing(i18n.t('Enter a refund note.'))
      setMissing('')
      if (gateway) setConfirm({ amount: refund, note })
      else if (method) void save(changes.act(opened, { action: 'refunds', amount: refund, method, note }))
    }, <>
      <p>{i18n.t('Refundable balance')}: <bdi>{formatKWD(balance)}</bdi></p>
      <label>{i18n.t('Amount in KWD')}<Input type="number" inputMode="decimal" dir="ltr" name="amount" className="mt-1 min-h-12" min={gateway ? 0.01 : 0.001}
        max={gateway ? Math.min(balance, 99999999.99) : balance} step={gateway ? 0.01 : 0.001} required /></label>
      <label>{i18n.t('Refund method')}<select className={select} required value={method} onChange={e => setMethod(e.target.value as typeof method)}>
        <option value="">{i18n.t('Select method')}</option>
        {Object.entries(refundMethods()).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        {order.upi_status === 'paid' && balance >= 0.01 && <option value="gateway">{i18n.t('Send through uPayments')}</option>}
      </select></label>
      <label>{i18n.t('Refund note')}<Input name="note" className="mt-1 min-h-12" required maxLength={500} dir="auto" /></label>
    </>)}
    {confirm && <ConfirmDialog message={i18n.t('Send a refund of {amount} through uPayments?', { amount: formatKWD(confirm.amount) })}
      onCancel={() => setConfirm(undefined)}
      onConfirm={() => { setConfirm(undefined); void save(changes.act(opened, { action: 'gateway', ...confirm })) }} />}
  </>
}
