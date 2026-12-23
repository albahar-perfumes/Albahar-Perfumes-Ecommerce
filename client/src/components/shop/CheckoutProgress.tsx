import { useRef } from 'react'
import { useLingui } from '@lingui/react'
import { useLocale } from '../../contexts/LocaleContext'
import { useSettings } from '../../contexts/SettingsContext'
import { ShopIcon } from './ShopIcon'
import './checkout.css'

export function CheckoutProgress({ current }: { current: 'cart' | 'delivery' | 'payment' }) {
  const { i18n } = useLingui()
  const steps = { cart: i18n.t('Cart'), delivery: i18n.t('Delivery'), payment: i18n.t('Payment') }
  const index = Object.keys(steps).indexOf(current)
  return <ol className="order-progress" aria-label={i18n.t('Checkout progress')}>
    {Object.entries(steps).map(([id, label], i) => <li key={id} aria-current={id === current ? 'step' : undefined}>
      {i < index && <ShopIcon name="check" />}{label}
    </li>)}
  </ol>
}

export function DeliveryEstimate() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { settings, failed, reload } = useSettings()
  const text = settings?.deliveryEstimate?.[locale]
  // A new promise starts at the first line, even during a keyboard scroll.
  const restoreFocus = useRef(false)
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
