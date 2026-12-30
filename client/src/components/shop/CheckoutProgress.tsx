import { useRef } from 'react'
import { Link } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import type { Destination } from '../../../../server/lib/destinations'
import { useLocale } from '../../contexts/LocaleContext'
import { useSettings } from '../../contexts/SettingsContext'
import { ShopIcon } from './ShopIcon'
import './checkout.css'

// Keep a late announcement in the same row as the back link on both order pages.
export function OrderNavigation({ cart = false, product }: { cart?: boolean; product?: string }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const announcement = useSettings().settings?.announcement
  const label = product ? i18n.t('Back to product') : cart ? i18n.t('Continue Shopping') : i18n.t('Back to cart')
  return <div className="order-navigation">
    <Link className="g1-text-link" to={product ?? (cart ? '/products' : '/cart')} aria-label={label}>
      <ShopIcon name="arrow" /><span>{label}</span>
    </Link>
    {announcement?.enabled && (announcement.link
      ? <a key={locale} className="order-announcement underline" href={announcement.link}>{announcement[locale]}</a>
      : <p key={locale} tabIndex={0} className="order-announcement">{announcement[locale]}</p>)}
  </div>
}

export function CheckoutProgress({ current, direct }: { current: 'cart' | 'delivery' | 'payment'; direct?: boolean }) {
  const { i18n } = useLingui()
  const steps = { cart: direct ? i18n.t('Product') : i18n.t('Cart'), delivery: i18n.t('Delivery'), payment: i18n.t('Payment') }
  const index = Object.keys(steps).indexOf(current)
  return <ol className="order-progress" aria-label={i18n.t('Checkout progress')}>
    {Object.entries(steps).map(([id, label], i) => <li key={id} aria-current={id === current ? 'step' : undefined}>
      {i < index && <ShopIcon name="check" />}{label}
    </li>)}
  </ol>
}

/** The Kuwait estimate from the store settings, or the estimate of the country the shopper chose. Null hides it while that country's estimate is unknown. */
export function DeliveryEstimate({ abroad }: { abroad?: Destination['estimate'] | null }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { settings, failed, reload } = useSettings()
  const text = (abroad ?? settings?.deliveryEstimate)?.[locale]
  // A new promise starts at the first line, even during a keyboard scroll.
  const restoreFocus = useRef(false)
  // The server sends an empty text while staff still have to finish it.
  if (text === '' || abroad === null) return null
  return <div key={text} className="order-estimate" role="region" aria-label={i18n.t('Delivery estimate')} tabIndex={text ? 0 : undefined}
    ref={node => {
      if (!node) return
      if (restoreFocus.current) node.focus({ preventScroll: true })
      return () => { restoreFocus.current = document.activeElement === node }
    }}>
    {text ? <><ShopIcon name="truck" /><span>{text}</span></> : failed || settings ? <p role="alert">
      {i18n.t('Failed to load data')} <button type="button" className="underline min-h-11" onClick={reload}>{i18n.t('Retry')}</button>
    </p> : <span className="store-skeleton w-48" />}
  </div>
}
