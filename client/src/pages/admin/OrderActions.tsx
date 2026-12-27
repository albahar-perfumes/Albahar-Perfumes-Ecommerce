import { useEffect, useRef, useState } from 'react'
import { i18n } from '@lingui/core'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Input } from '../../components/Input'
import { submitOrderAction } from '../../lib/api/admin'
import { BRANCH_KEYS } from '../../lib/config'
import { refundMethods } from '../../lib/orderLabels'
import { formatKWD } from '../../lib/pricing'
import type { AdminOrder, RefundMethod } from '../../lib/types'

type Action = Parameters<typeof submitOrderAction>[1]
type Props = {
  order: AdminOrder
  locale: string
  pack: boolean
  payments: boolean
  reload: (message?: string) => void
  done: (message: string, payment: AdminOrder['payment_status']) => void
  branchName: (key: string) => string
}
const select = 'block w-full min-h-12 mt-1 p-2 rounded-sm border border-border bg-surface-raised'

// Navigation can unmount an order while its request is still in flight.
const pendingWrites = new Map<number, Promise<unknown>>()

export function OrderActions({ order, locale, pack, payments, reload, done, branchName }: Props) {
  const [previousWrite] = useState(() => pendingWrites.get(order.id))
  const [busy, setBusy] = useState(!!previousWrite)
  useEffect(() => {
    if (!previousWrite) return
    let mounted = true
    const refresh = () => { if (mounted) reload() }
    previousWrite.then(refresh, refresh)
    return () => { mounted = false }
  }, [previousWrite, reload])
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<{ message: string; request: Action }>()
  const [quantities, setQuantities] = useState<Record<number, string>>({})
  const [method, setMethod] = useState<RefundMethod | 'gateway' | ''>('')
  const history = order.history ?? []
  const refused = history.find(h => ['delivery_failed', 'refused'].includes(h.new_value))?.new_value === 'refused'
  const pending = order.upi_status === 'refund_pending'
  const balance = (order.refundable_fils ?? 0) / 1000
  const needsReference = history.some(h => h.needs_reference)
  const returned = new Map<number, number>()
  for (const event of history) {
    for (const i of event.items ?? []) returned.set(i.item_id, (returned.get(i.item_id) ?? 0) + i.quantity)
  }
  const remaining = (order.items ?? []).map(item => ({ ...item, left: item.quantity - (returned.get(item.id) ?? 0) })).filter(i => i.left > 0)
  const items = remaining.map(i => ({ item_id: i.id, quantity: Number(quantities[i.id]) })).filter(i => i.quantity > 0)
  const full = remaining.every(i => Number(quantities[i.id]) === i.left)

  const correction = useRef<HTMLDetailsElement>(null)
  const collected = order.payment_status === 'paid'
  const correctionRefusal = order.payment_status === 'refunded' || history.some(h => ['refund', 'refund_pending', 'refund_confirmed'].includes(h.new_value))
    ? i18n.t('You cannot change the payment status because a refund has already been recorded for this order.')
    : order.settlement_status === 'received' ? i18n.t('You cannot change the payment status because the store has received the settlement for this order.') : ''

  async function submit(request: Action) {
    if (busy || pendingWrites.has(order.id)) return
    setBusy(true)
    setError('')
    try {
      const write = submitOrderAction(order, request)
      pendingWrites.set(order.id, write)
      await write
      if (request.action === 'cash-payment') {
        done(request.payment_status === 'paid' ? i18n.t('Payment status for order {id} is now Paid.', { id: order.id })
          : i18n.t('Payment status for order {id} is now Pending.', { id: order.id }), request.payment_status)
        setBusy(false)
        // The order stays on screen, so close the form. Keep keyboard focus beside it unless staff moved on.
        if (correction.current) {
          const focused = document.activeElement
          const here = focused === document.body || correction.current.contains(focused)
          correction.current.open = false
          correction.current.querySelector('form')?.reset()
          if (here) correction.current.querySelector('summary')?.focus()
        }
      } else reload()
    } catch (e) {
      // A lost response can still leave a pending request that needs a status check.
      if (request.action === 'gateway') {
        reload(i18n.t('Refund unconfirmed. Check uPayments before trying again.'))
        return
      }
      const code = e instanceof Error ? e.message : ''
      setError(code === 'RETURN_WINDOW' ? i18n.t('This order has no verified delivery within the return window.')
        : code === 'REFUND_RECORDED' ? i18n.t('You cannot change the payment status because a refund has already been recorded for this order.')
        : code === 'SETTLEMENT_RECEIVED' ? i18n.t('You cannot change the payment status because the store has received the settlement for this order.')
        : code === 'INVALID_RETURN' ? i18n.t('Check the remaining quantities before recording this return.')
        : code === 'REFUND_UNCONFIRMED' ? i18n.t('Refund unconfirmed. Check uPayments before trying again.')
        : i18n.t('Refresh the order and check its history before trying again.'))
      setBusy(false)
    } finally {
      pendingWrites.delete(order.id)
    }
  }

  return <div className="text-sm empty:hidden [&_button]:min-h-11 [&_button:disabled]:opacity-60 [&_summary]:min-h-11 [&_summary]:cursor-pointer [&_summary]:py-3">
    {pack && order.status === 'delivery_failed' && !refused && order.user_phone && (
      <Button variant="ghost" disabled={busy} onClick={() => setConfirm({ request: { action: 'refusal' },
        message: i18n.t('Did the customer refuse delivery? Two refusals block cash on delivery for this number.') })}>{i18n.t('Mark as refused')}</Button>
    )}
    {order.cash_blocked && <div className="flex flex-wrap items-center gap-x-4">
      <span>{i18n.t('Cash on delivery blocked')}</span>
      {payments && <Button variant="ghost" disabled={busy} onClick={() => setConfirm({ request: { action: 'clear-cash-block' },
        message: i18n.t('Restore cash on delivery for {phone}?', { phone: order.user_phone }) })}>{i18n.t('Restore cash on delivery')}</Button>}
    </div>}
    {payments && order.payment_method === 'cash_on_delivery' && ['delivered', 'returned'].includes(order.status) && <details ref={correction}>
      <summary>{order.payment_status !== 'pending' ? i18n.t('Cash not collected') : i18n.t('Cash collected')}</summary>
      {correctionRefusal ? <p className="pb-3">{correctionRefusal}</p> : <form key={order.payment_status} className="grid gap-3 pb-3" onSubmit={e => {
        e.preventDefault()
        const note = String(new FormData(e.currentTarget).get('note')).trim()
        if (!note) return setError(i18n.t('Enter a reason for the change.'))
        void submit({ action: 'cash-payment', payment_status: collected ? 'pending' : 'paid', note })
      }}>
        <p>{collected
          ? i18n.t('If the driver did not collect {amount} in cash, change the payment status from Paid to Pending. The fulfilment status does not change.', { amount: formatKWD(order.total) })
          : i18n.t('If the driver collected {amount} in cash, change the payment status from Pending to Paid. The fulfilment status does not change.', { amount: formatKWD(order.total) })}</p>
        <label>{i18n.t('Reason for change')}<Input name="note" className="min-h-11" required maxLength={500} dir="auto" /></label>
        <p className="text-ink-muted">{i18n.t('Your name and reason will appear in the order history.')}</p>
        <Button className="justify-self-start" disabled={busy}>{collected ? i18n.t('Set to Pending') : i18n.t('Set to Paid')}</Button>
      </form>}
    </details>}
    {payments && order.status === 'delivered' && remaining.length > 0 && <details>
      <summary>{i18n.t('Record return')}</summary>
      <form className="grid gap-2 pb-3" onSubmit={e => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        if (!data.has('sealed') || !items.length) return
        void submit({ action: 'returns', branch: String(data.get('branch')), sealed: true, ...(full ? { kind: 'full' } : { kind: 'partial', items }) })
      }}>
        <label>{i18n.t('Return branch')}<select className={select} name="branch" required defaultValue="">
          <option value="">{i18n.t('Select branch')}</option>
          {BRANCH_KEYS.map(key => <option key={key} value={key}>{branchName(key)}</option>)}
        </select></label>
        {remaining.map(item => <label key={item.id} className="flex items-center justify-between gap-3">
          <span>{locale === 'ar' ? item.product_name_ar : item.product_name_en} {' '}
            {locale === 'ar' ? item.variant_name_ar : item.variant_name_en} · {i18n.t('{count} remaining', { count: item.left })}</span>
          <Input className="max-w-24 min-h-11" type="number" min={0} max={item.left} step={1} placeholder="0"
            value={quantities[item.id] ?? ''} onChange={e => setQuantities({ ...quantities, [item.id]: e.target.value })} />
        </label>)}
        <label className="flex gap-3 items-center min-h-11"><input type="checkbox" name="sealed" required />{i18n.t('Received sealed at the branch')}</label>
        <Button className="justify-self-start" disabled={busy || !items.length}>{full ? i18n.t('Return all remaining items') : i18n.t('Record partial return')}</Button>
      </form>
    </details>}
    {payments && pending && <form onSubmit={e => {
      e.preventDefault()
      const reference = new FormData(e.currentTarget).get('reference')
      void submit({ action: 'check-refund', reference: reference ? String(reference).trim() : undefined })
    }}>
      {needsReference && <label>{i18n.t('Refund order ID from uPayments')}<Input name="reference" dir="ltr" required maxLength={255} /></label>}
      <Button variant="ghost" disabled={busy}>{i18n.t('Check uPayments refund')}</Button>
    </form>}
    {payments && order.payment_status === 'paid' && !pending && balance > 0 && <details>
      <summary>{i18n.t('Record refund')}</summary>
      <form className="grid gap-3 pb-3" onSubmit={e => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        const amount = Number(data.get('amount'))
        const note = String(data.get('note')).trim()
        if (!note) return setError(i18n.t('Enter a refund note.'))
        if (method === 'gateway') setConfirm({ request: { action: 'gateway', amount, note },
          message: i18n.t('Send a refund of {amount} through uPayments?', { amount: formatKWD(amount) }) })
        else if (method) void submit({ action: 'refunds', amount, method, note })
      }}>
        <p>{i18n.t('Refundable balance')}: <bdi>{formatKWD(balance)}</bdi></p>
        <label>{i18n.t('Amount in KWD')}<Input type="number" dir="ltr" name="amount" min={method === 'gateway' ? 0.01 : 0.001}
          max={method === 'gateway' ? Math.min(balance, 99999999.99) : balance} step={method === 'gateway' ? 0.01 : 0.001} required /></label>
        <label>{i18n.t('Refund method')}<select className={select} required value={method} onChange={e => setMethod(e.target.value as typeof method)}>
          <option value="">{i18n.t('Select method')}</option>
          {Object.entries(refundMethods()).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          {order.upi_status === 'paid' && balance >= 0.01 && <option value="gateway">{i18n.t('Send through uPayments')}</option>}
        </select></label>
        <label>{i18n.t('Refund note')}<Input name="note" required maxLength={500} dir="auto" /></label>
        <Button className="justify-self-start" disabled={busy}>{method === 'gateway' ? i18n.t('Send through uPayments') : i18n.t('Record completed refund')}</Button>
      </form>
    </details>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {confirm && <ConfirmDialog message={confirm.message} onCancel={() => setConfirm(undefined)}
      onConfirm={() => { setConfirm(undefined); void submit(confirm.request) }} />}
  </div>
}
