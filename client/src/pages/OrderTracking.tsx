import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { PageState } from '../components/PageState'
import { InvoiceButtons } from '../components/InvoiceButtons'
import { Seo } from '../components/Seo'
import { useAuth } from '../contexts/AuthContext'
import { useLocale } from '../contexts/LocaleContext'
import { getTracking, type Tracking } from '../lib/api/orders'
import type { OrderStatus } from '../lib/config'
import { customerStatusLabel } from '../lib/orderLabels'

const progress: OrderStatus[] = ['placed', 'confirmed', 'packed', 'dispatched', 'delivered']

export function OrderTracking() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const sig = params.get('sig') ?? ''
  const { token } = useAuth()
  return <TrackingDetails key={`${id}:${sig}:${token}`} id={Number(id)} sig={sig} />
}

function TrackingDetails({ id, sig }: { id: number; sig: string }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const [order, setOrder] = useState<Tracking | null>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    getTracking(id, sig, signal)
      .then(data => { if (!signal.aborted) setOrder(data) })
      .catch(() => { if (!signal.aborted) setOrder(null) })
    return () => controller.abort()
  }, [id, sig])

  const title = i18n.t('Track order')
  return (
    <div className="mx-auto max-w-lg px-5 py-10 sm:py-16">
      <Seo title={title} />
      <h1 className="text-3xl font-display mb-6">{title} {order && <bdi>#{order.id}</bdi>}</h1>
      <PageState loading={order === undefined} error={order === null ? i18n.t('Could not load this order. Check your link or sign in to the account that placed it.') : null}>
        {order && <>
          <InvoiceButtons id={id} sig={user ? undefined : sig} />
          <ol className="ms-2 mt-8">
            {timeline(order).map(({ status, time, current, upcoming }, index) => (
              <li key={index} aria-current={current ? 'step' : undefined}
                className="relative border-s border-border last:border-transparent ps-6 pb-7 flex items-baseline justify-between gap-x-4 gap-y-1 flex-wrap">
                <span aria-hidden="true" className={`absolute top-1.5 -start-1.5 size-3 rounded-full border ${upcoming ? 'bg-bg border-ink-muted' : 'bg-primary-text border-primary-text'} ${current ? 'outline-1 outline-offset-3 outline-primary-text' : ''}`} />
                <span className={current ? 'text-primary-text font-semibold' : upcoming ? 'text-ink-muted' : ''}>{customerStatusLabel(status)}</span>
                {time && <time className="text-sm text-ink-muted tabular-nums" dateTime={time}>
                  {new Date(time).toLocaleString(locale === 'ar' ? 'ar-KW' : 'en-KW', { timeZone: 'Asia/Kuwait', dateStyle: 'medium', timeStyle: 'short' })}
                </time>}
              </li>
            ))}
          </ol>
          {order.delivery_tracking_url && <a href={order.delivery_tracking_url} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center min-h-12 px-6 rounded-md bg-[var(--color-primary-button)] text-white hover:brightness-110">{i18n.t('Track courier')}</a>}
        </>}
      </PageState>
      <div className="mt-6 border-t border-border pt-3"><Link className="inline-flex items-center min-h-11 text-primary-text underline" to="/contact">{i18n.t('Contact Us')}</Link></div>
    </div>
  )
}

function timeline(order: Tracking) {
  const steps = order.steps.map(({ status, time }) => ({ status, time: time.replace(' ', 'T') + 'Z', current: false, upcoming: false }))
  // Imported orders can have a current state without a recorded transition time.
  if (steps.at(-1)?.status !== order.status) steps.push({ status: order.status, time: '', current: false, upcoming: false })
  steps[steps.length - 1].current = true
  const index = progress.indexOf(order.status)
  if (index >= 0) {
    for (const status of progress.slice(index + 1)) steps.push({ status, time: '', current: false, upcoming: true })
  }
  return steps
}
