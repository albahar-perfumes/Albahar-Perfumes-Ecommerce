import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { InvoiceButtons } from '../components/InvoiceButtons'
import { Seo } from '../components/Seo'
import { Skeleton } from '../components/Skeleton'
import { ShopIcon } from '../components/shop/ShopIcon'
import { FormError, SplitPage } from '../components/shop/ShopPage'
import { useAuth } from '../contexts/AuthContext'
import { useLocale } from '../contexts/LocaleContext'
import { getTracking, type Tracking } from '../lib/api/orders'
import type { OrderStatus } from '../lib/config'
import { customerStatusLabel } from '../lib/orderLabels'
import { shopTime } from '../lib/shopDate'
import { countryAbroad, dutiesNote } from '../lib/abroad'

const progress: OrderStatus[] = ['placed', 'confirmed', 'packed', 'dispatched', 'delivered']

export function OrderTracking() {
  const { id } = useParams()
  const sig = useLocation().state?.sig ?? ''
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
  const abroad = countryAbroad(order)
  return (
    <SplitPage title={<>{title} {id > 0 && <bdi>#{id}</bdi>}</>} action={<div className="shop-track">
      {order?.delivery_tracking_url && <a href={order.delivery_tracking_url} target="_blank" rel="noopener noreferrer"
        data-variant="primary" className="shared-button shop-button">{i18n.t('Track courier')}</a>}
      {order !== null && <div className="shop-track-invoice">{order && <InvoiceButtons id={id} sig={user ? undefined : sig} />}</div>}
      {abroad && order && <div className="shop-switch">
        {order.estimate && <p>{i18n.t('Delivery estimate')}: {order.estimate[locale]}</p>}
        {order.duties && <p>{dutiesNote(order.duties, abroad)}</p>}
        <Link className="shop-link" to="/international">{i18n.t('International shipping and returns')}</Link>
      </div>}
      <p className="shop-switch">{i18n.t('Need help with this order?')} <Link className="shop-link" to="/contact">{i18n.t('Contact Us')}</Link></p>
    </div>}>
      <Seo title={title} />
      {order === null ? <FormError>{i18n.t('Could not load this order. Check your link or sign in to the account that placed it.')}</FormError>
        : order ? <ol className="shop-steps">
          {timeline(order).map(({ status, time, current, upcoming }, index) => (
            <li key={index} aria-current={current ? 'step' : undefined} className={current || upcoming ? undefined : 'done'}>
              <span className="shop-dot">{!upcoming && <ShopIcon name={progress.includes(status as OrderStatus) ? 'check' : 'close'} />}</span>
              <strong>{customerStatusLabel(status)}</strong>
              {time && <time dateTime={time}>{shopTime(time, locale)}</time>}
            </li>
          ))}
        </ol> : <>
          <p role="status" className="sr-only">{i18n.t('Loading...')}</p>
          <ol className="shop-steps" aria-hidden="true">
            {progress.map(status => <li key={status}><span className="shop-dot" /><strong><Skeleton /></strong></li>)}
          </ol>
        </>}
    </SplitPage>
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
