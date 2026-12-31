import { useState } from 'react'
import { useLingui } from '@lingui/react'
import { cancelReported, cancelRequested, cancelUnknown } from '../../../../server/lib/destinations'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Input } from '../../components/Input'
import { countryAbroad, countryName } from '../../lib/abroad'
import { fetchPdf, saveFile } from '../../lib/api/core'
import { customsLabel, dutiesLabel } from '../../lib/orderLabels'
import type { AdminOrder, CustomsStatus } from '../../lib/types'
import type { OrderChanges } from './useOrderChanges'

const link = 'inline-flex items-center min-h-11 underline underline-offset-4 text-primary-text'
const customs: CustomsStatus[] = ['waiting', 'held', 'cleared']

type Props = { order: AdminOrder; changes: OrderChanges; busy: boolean; allowed: boolean }

/** An order abroad: its terms, its Pack N Move parcel and its customs papers. */
export function Shipment({ order, changes, busy, allowed }: Props) {
  const { i18n } = useLingui()
  const [failed, setFailed] = useState(false)
  const { id, delivery_id: number, delivery_event: event } = order
  const country = countryAbroad(order)
  const moving = ['packed', 'dispatched'].includes(order.status)
  const deciding = [cancelRequested, cancelUnknown, cancelReported].some(status => status === order.delivery_status)
  async function invoice() {
    setFailed(false)
    try { saveFile(await fetchPdf(`/admin/orders/${id}/commercial-invoice`), `ALB-${id}-commercial-invoice.pdf`) } catch { setFailed(true) }
  }
  return <section className="border-t border-border pt-4 text-sm space-y-2">
    <h3 className="font-semibold mb-1">{i18n.t('International shipping')}</h3>
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 [&_dt]:text-ink-muted">
      <dt>{i18n.t('Destination')}</dt><dd>{country && countryName(country)}</dd>
      <dt>{i18n.t('Carrier')}</dt><dd>{i18n.t('Pack N Move')} {number && number !== 'reserving' && <bdi>{number}</bdi>}</dd>
      {order.duties && <><dt>{i18n.t('Import duties')}</dt><dd>{dutiesLabel(order.duties)}</dd></>}
      <dt>{i18n.t('Customs status')}</dt><dd>{customsLabel(order.customs_status)}</dd>
      {event && <><dt>{i18n.t('Latest tracking')}</dt><dd dir="auto">{[event.title, event.location, event.notes, event.at].filter(Boolean).join(' · ')}</dd></>}
    </dl>
    <div className="flex flex-wrap items-center gap-x-5">
      {order.delivery_label_url && <a href={order.delivery_label_url} target="_blank" rel="noreferrer" className={link}>{i18n.t('Shipping label')}</a>}
      <button type="button" className={`${link} cursor-pointer`} onClick={() => void invoice()}>{i18n.t('Commercial invoice')}</button>
      {order.delivery_tracking_url && <a href={order.delivery_tracking_url} target="_blank" rel="noreferrer" className={link}>{i18n.t('Tracking')}</a>}
    </div>
    {moving && order.delivery_error && <p className="text-destructive font-semibold">
      {i18n.t('The courier that Pack N Move uses refused this shipment. Correct it in the Pack N Move portal before you send the parcel.')} <bdi>{order.delivery_error}</bdi></p>}
    {moving && !order.delivery_label_url && <p>{i18n.t('Pack N Move sent no label. Open shipment {number} in its portal and print the label there.', { number })}</p>}
    {failed && <p role="alert" className="text-destructive">{i18n.t('Could not open the commercial invoice. Try again.')}</p>}
    {allowed && moving && <label className="block">{i18n.t('Change the customs status')}
      <select className="block w-full min-h-12 mt-1 p-2 border border-ink-muted bg-bg" aria-disabled={busy} value={order.customs_status ?? ''}
        onChange={e => { const next = customs.find(status => status === e.target.value); if (next && !busy) void changes.setCustoms(order, next) }}>
        <option value="" disabled>{customsLabel()}</option>
        {customs.map(status => <option key={status} value={status}>{customsLabel(status)}</option>)}
      </select></label>}
    {number === 'reserving' && <Unconfirmed order={order} changes={changes} busy={busy} allowed={allowed} />}
    {deciding && <Cancellation key={order.cancel_request} order={order} changes={changes} busy={busy} allowed={allowed} />}
  </section>
}

/** The answer to a booking was lost. The carrier cannot search by reference, so staff look in its portal. */
function Unconfirmed({ order, changes, busy, allowed }: Props) {
  const { i18n } = useLingui()
  const [number, setNumber] = useState('')
  const [note, setNote] = useState('')
  const [confirm, setConfirm] = useState(false)
  const reference = order.booking_reference ?? `ALB-${order.id}`
  if (order.delivery_status !== 'booking_unknown') return <p>{i18n.t('Booking courier...')}</p>
  return <>
    <p className="font-semibold">{i18n.t('Pack N Move did not confirm this booking. Find the reference {reference} in the Pack N Move portal.', { reference })}</p>
    {allowed && <form className="grid gap-2" onSubmit={e => { e.preventDefault(); void changes.checkBooking(order, number.trim()) }}>
      <label>{i18n.t('Shipment number from the portal')}<Input dir="ltr" inputMode="numeric" className="mt-1 min-h-12" value={number} onChange={e => setNumber(e.target.value)} required /></label>
      <Button variant="secondary" className="disabled:opacity-60" disabled={busy || !number.trim()}>{i18n.t('Use this shipment')}</Button>
    </form>}
    {allowed && <details>
      <summary className="cursor-pointer min-h-11 py-3">{i18n.t('The portal has no shipment with this reference')}</summary>
      <label>{i18n.t('How did you check?')}<Input className="mt-1 min-h-12" maxLength={500} disabled={busy} value={note} onChange={e => setNote(e.target.value)} /></label>
      <Button className="mt-2 disabled:opacity-60" variant="secondary" disabled={busy || !note.trim()} onClick={() => setConfirm(true)}>{i18n.t('Release booking hold')}</Button>
      {confirm && <ConfirmDialog message={i18n.t('Are you sure that Pack N Move has no shipment for {reference}? Releasing the hold allows a second booking.', { reference })}
        onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); void changes.releaseBooking(order, reference, note.trim()) }} />}
    </details>}
  </>
}

/** The API cannot read the decision on a cancellation, so staff record what the carrier told them. */
function Cancellation({ order, changes, busy, allowed }: Props) {
  const { i18n } = useLingui()
  const [note, setNote] = useState('')
  const settle = (approved: boolean) => { if (!busy && note.trim()) void changes.settleCancellation(order, approved, note.trim()) }
  return <>
    <p className="font-semibold">{order.delivery_status === cancelRequested ? i18n.t('Pack N Move is reviewing the cancellation. Record its decision here.')
      : order.delivery_status === cancelReported ? i18n.t('Tracking shows that this shipment is cancelled. Check it in the Pack N Move portal and record what you see before you book again.')
      : i18n.t('Pack N Move did not answer the cancellation. Look for the request in its portal. If it is there, record the decision here. If not, cancel the order again.')}</p>
    {allowed && <>
      <label className="block">{i18n.t('Where did you see the decision?')}<Input className="mt-1 min-h-12" maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
      <div className="admin-two">
        <button type="button" className="admin-button" aria-disabled={busy || !note.trim()} onClick={() => settle(true)}>{i18n.t('Approved, shipment cancelled')}</button>
        <button type="button" className="admin-button" aria-disabled={busy || !note.trim()} onClick={() => settle(false)}>{i18n.t('Rejected, shipment continues')}</button>
      </div>
    </>}
  </>
}
