import { useLingui } from '@lingui/react'
import { refundMethods, settlementLabel, statusLabel } from '../../lib/orderLabels'
import { formatKWD } from '../../lib/pricing'
import type { AdminOrder } from '../../lib/types'

export function OrderHistory({ order, locale, branchName }: { order: AdminOrder; locale: string; branchName: (key: string) => string }) {
  const { i18n } = useLingui()
  const actors = { armada: i18n.t('Armada'), pack_n_move: i18n.t('Pack N Move'), staff: i18n.t('Staff member'), gateway: i18n.t('Payment gateway'), customer: i18n.t('Customer'), system: i18n.t('System') }
  return (
    <section className="border-border border-t pt-4">
      <h3 className="font-semibold mb-3">{i18n.t('Order history')}</h3>
      <ol>
        {order.history?.map(event => {
          // A cash correction carries the words staff typed. Other notes are fixed codes.
          const reason = event.field === 'payment' && event.actor === 'staff' && event.old_value ? event.note : null
          const code = reason ? null : event.note
          const label = event.field === 'settlement' ? settlementLabel : statusLabel
          return <li key={event.id} className="relative border-s border-border last:border-transparent ps-4 pb-4 text-sm wrap-anywhere">
            <span className="absolute top-1.5 -start-1 size-2 rounded-full bg-primary" />
            {event.field === 'invoice' ? <p>{event.new_value === 'email' ? i18n.t('Invoice emailed') : i18n.t('Invoice prepared for WhatsApp')}</p> :
            <p>{event.field === 'settlement' ? i18n.t('Settlement') : event.field === 'payment' ? i18n.t('Payment') : i18n.t('Fulfilment')}: {' '}
              {event.old_value && code !== 'migration' && <>{label(event.old_value)} {locale === 'ar' ? '←' : '→'} </>}
              {label(event.new_value)}</p>}
            <div className="flex justify-between flex-wrap gap-x-2 text-ink-muted">
              <span>{(locale === 'ar' ? event.name_ar : event.name_en) || actors[event.actor]}</span>
              <time dateTime={event.created_at.replace(' ', 'T') + 'Z'}>{new Date(event.created_at + 'Z').toLocaleString(locale === 'ar' ? 'ar-KW' : 'en-KW', { timeZone: 'Asia/Kuwait', dateStyle: 'short', timeStyle: 'short' })}</time>
            </div>
            {event.field === 'settlement' && event.new_value === 'received' && event.note && <p>{i18n.t('Received date')}: <bdi>{event.note}</bdi></p>}
            {event.method && event.amount != null ? <>
              <p><bdi>{formatKWD(event.amount)}</bdi> · {refundMethods()[event.method]}</p>
              <p dir="auto">{event.note}</p>
            </> : event.items?.length ? <>
              <p>{branchName(event.note ?? '')}</p>
              {event.items.map(line => {
                const item = order.items.find(i => i.id === line.item_id)
                return <p key={line.item_id}>{locale === 'ar' ? item?.product_name_ar : item?.product_name_en} {' '}
                  {locale === 'ar' ? item?.variant_name_ar : item?.variant_name_en} × {line.quantity}
                  {!!line.stock_held && <strong className="block text-primary-text">{i18n.t('Not added to stock. Check the size and adjust stock manually.')}</strong>}</p>
              })}
            </> : <>
              {reason && <p dir="auto">{reason}</p>}
              {code === 'expired' && <p>{i18n.t('Payment timed out')}</p>}
              {code === 'courier_cancelled' && <p>{event.actor === 'pack_n_move' ? i18n.t('Pack N Move cancelled the shipment.') : i18n.t('Armada cancelled the booking. Book a new courier.')}</p>}
              {code === 'staff_cancelled' && <p>{i18n.t('Staff cancelled the booking.')}</p>}
              {code === 'migration' && <p>{i18n.t('Status at migration')}</p>}
              {code === 'legacy_booking' && <p>{i18n.t('Existing courier booking')}</p>}
            </>}
          </li>
        })}
      </ol>
    </section>
  )
}
