import { i18n } from '@lingui/core'
import { statusLabel } from '../../lib/orderLabels'
import type { AdminOrder } from '../../lib/types'

export function OrderHistory({ order, locale }: { order: AdminOrder; locale: string }) {
  const actors = { armada: i18n.t('Armada'), staff: i18n.t('Staff member'), gateway: i18n.t('Payment gateway'), customer: i18n.t('Customer'), system: i18n.t('System') }
  return (
    <section className="border-border border-t pt-4 lg:border-t-0 lg:pt-0 lg:border-s lg:ps-6">
      <h3 className="text-xl font-display mb-3">{i18n.t('Order history')}</h3>
      <ol>
        {order.history?.map(event => (
          <li key={event.id} className="relative border-s border-border last:border-transparent ps-4 pb-4 text-sm">
            <span className="absolute top-1.5 -start-1 size-2 rounded-full bg-primary" />
            <p>{event.field === 'payment' ? i18n.t('Payment') : i18n.t('Fulfilment')}: {' '}
              {event.old_value && event.note !== 'migration' && <>{statusLabel(event.old_value)} {locale === 'ar' ? '←' : '→'} </>}
              {statusLabel(event.new_value)}</p>
            <div className="flex justify-between flex-wrap gap-x-2 text-ink-muted">
              <span>{(locale === 'ar' ? event.name_ar : event.name_en) || actors[event.actor]}</span>
              <time dateTime={event.created_at.replace(' ', 'T') + 'Z'}>{new Date(event.created_at + 'Z').toLocaleString(locale === 'ar' ? 'ar-KW' : 'en-KW', { timeZone: 'Asia/Kuwait', dateStyle: 'short', timeStyle: 'short' })}</time>
            </div>
            {event.note === 'expired' && <p>{i18n.t('Payment timed out')}</p>}
            {event.note === 'courier_cancelled' && <p>{i18n.t('Armada cancelled the booking. Book a new courier.')}</p>}
            {event.note === 'staff_cancelled' && <p>{i18n.t('Staff cancelled the booking.')}</p>}
            {event.note === 'migration' && <p>{i18n.t('Status at migration')}</p>}
            {event.note === 'legacy_booking' && <p>{i18n.t('Existing courier booking')}</p>}
          </li>
        ))}
      </ol>
    </section>
  )
}
