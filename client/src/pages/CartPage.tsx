import { useRef, useSyncExternalStore } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { Seo } from '../components/Seo'
import { useCart } from '../contexts/CartContext'
import { useAuth } from '../contexts/AuthContext'
import { cashAttempt } from '../lib/buyNow'
import { OrderAction } from '../components/OrderSummary'
import { useLocale } from '../contexts/LocaleContext'
import { formatKWD, cartKey, itemPrice, lineFils } from '../lib/pricing'
import { CartPriceNotice, Price } from '../components/Price'
import { useCartPrices } from '../hooks/useCartPrices'
import { ALBAHAR_BRAND } from '../lib/config'
import { shopImages } from '../lib/shopImages'
import { productUrl, rememberShopLink, restoreShopFocus } from '../lib/shopNavigation'
import { Quantity } from '../components/shop/Quantity'
import { ShopIcon } from '../components/shop/ShopIcon'
import { ShopPhoto } from '../components/shop/ShopPhoto'
import { CheckoutProgress, DeliveryEstimate, OrderNavigation } from '../components/shop/CheckoutProgress'
import { CountrySelect } from '../components/CountryAddress'
import { ExportNotice } from '../components/shop/ExportNotice'
import { useDestinations, useShippingCountry, useShippingQuote } from '../hooks/useShipping'
import { shippingLines } from '../lib/api/shipping'
import { closedNote, countryName, tooHeavyNote } from '../lib/abroad'
import '../components/shop/purchase.css'

export function CartPage() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { items, total, updateQuantity, removeItem, refreshPrices } = useCart()
  const { key } = useLocation()
  const prices = useCartPrices(refreshPrices)
  const { user } = useAuth()
  // A cash order may have used the last bottle before its confirmation reached this tab.
  const recoverCash = useSyncExternalStore(changed => {
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, () => !!cashAttempt(`cash:${user?.id ?? 'guest'}:cart`).current())
  const destinations = useDestinations()
  const { shipTo, setCountry } = useShippingCountry()
  const { quote, closed, failed: quoteFailed, retry: retryQuote } = useShippingQuote(shipTo, shippingLines(items))
  const refused = closed || (!!quote && (quote.tooHeavy || quote.blocked.length > 0))
  const estimate = closed ? null : quote?.estimate ?? destinations?.find(d => d.country === shipTo)?.estimate
  const fee = quote?.freeOver != null && total >= quote.freeOver ? 0 : quote?.fee ?? null
  const priced = quote && !refused && fee !== null
  const checkoutDisabled = prices.shortage ? !recoverCash : shipTo && !priced
  const heading = useRef<HTMLHeadingElement>(null)
  const rows = useRef(new Map<string, HTMLAnchorElement>())
  const savings = items.reduce((sum, item) => {
    const list = (item.variant ?? item.product).list_price
    const price = itemPrice(item)
    return list != null && list > price ? sum + lineFils(list - price, item.quantity) : sum
  }, 0) / 1000
  return <div className="g1-shop order-page">
    <Seo title={i18n.t('Cart')} description={i18n.t('Your shopping cart at {brand}', { brand: ALBAHAR_BRAND })} />
    <OrderNavigation cart />
    <div className="order-head">
      <h1 className="g1-shop-title" ref={heading} tabIndex={-1}>{i18n.t('Your Cart')}</h1>
      {items.length > 0 && <CheckoutProgress current="cart" />}
    </div>
    {items.length === 0 ? <div className="g1-empty-cart">
      <ShopIcon name="bag" /><h2>{i18n.t('Your cart is empty')}</h2>
      <p>{i18n.t('Discover our collection of premium oud, incense, and musk oils.')}</p>
      <Link className="g1-buy" to="/products">{i18n.t('Browse Products')} <ShopIcon name="arrow" /></Link>
    </div> : <div className="order-layout">
      <div>
        <ul className="g1-cart-items">
          {items.map((item, index) => {
            const { product, variant } = item
            const name = locale === 'ar' ? product.name_ar : product.name_en
            const size = variant ? (locale === 'ar' ? variant.name_ar : variant.name_en) : product.volume
            const label = [name, size].filter(Boolean).join(' · ')
            const stock = variant?.stock ?? product.available_quantity
            const atLimit = stock != null && item.quantity >= stock
            const id = cartKey(product.id, variant?.id)
            const blocked = quote?.blocked.some(line => line.product_id === product.id && line.variant_id === (variant?.id ?? null))
            return <li key={id} className="g1-cart-item">
              <Link to={productUrl(product.slug || String(product.id), variant?.id)} state={{ shopBack: true }}
                className="g1-cart-product" aria-label={label} aria-describedby={[atLimit && `stock-${id}`, blocked && `blocked-${id}`].filter(Boolean).join(' ') || undefined}
                onClick={e => rememberShopLink(e, key, id)} ref={el => {
                  if (el) rows.current.set(id, el); else rows.current.delete(id)
                  restoreShopFocus(el, key, id)
                }}>
                <span className="g1-cart-photo"><ShopPhoto src={shopImages(product.images)[0]} size={200} /></span>
                <span><strong>{name}</strong>{size && <bdi>{size}</bdi>}
                  {atLimit && <span id={`stock-${id}`} className="order-limit block text-sm text-ink-muted">{i18n.t('Quantity limit reached')}</span>}
                  {blocked && shipTo && <span id={`blocked-${id}`} className="order-blocked">{i18n.t('We cannot ship this product to {country}.', { country: countryName(shipTo) })}</span>}
                </span>
              </Link>
              <div className="g1-price">
                {items.length === 1 && item.quantity > 1 && <span className="g1-unit">{i18n.t('Unit price')}</span>}
                <Price item={{ price: itemPrice(item), list_price: (variant ?? product).list_price }} quantity={items.length === 1 ? 1 : item.quantity} />
              </div>
              <Quantity label={label} value={item.quantity} max={stock} onStep={step => updateQuantity(product.id, variant?.id, step)} />
              <button type="button" className="g1-remove" aria-label={`${i18n.t('Remove')}: ${label}`} onClick={() => {
                const next = items[index + 1] ?? items[index - 1]
                const target = next ? rows.current.get(cartKey(next.product.id, next.variant?.id)) : heading.current
                target?.focus({ preventScroll: true })
                removeItem(product.id, variant?.id)
              }}><ShopIcon name="remove" /></button>
            </li>
          })}
        </ul>
      </div>
      <aside className="order-summary" aria-labelledby="summary-title">
        <h2 id="summary-title">{i18n.t('Order summary')}</h2>
        <div className="order-breakdown">
          {savings > 0 && <>
            <div><span>{i18n.t('Original total')}</span><bdi dir="ltr">{formatKWD(total + savings)}</bdi></div>
            <div><span>{i18n.t('Sale savings')}</span><bdi dir="ltr">-{formatKWD(savings)}</bdi></div>
          </>}
          <div><span>{i18n.t('Subtotal')}</span><bdi dir="ltr">{formatKWD(total)}</bdi></div>
          <div><span>{i18n.t('Delivery')}</span>{priced ? <bdi dir="ltr">{formatKWD(fee)}</bdi> : <span>{i18n.t('Calculated at checkout')}</span>}</div>
        </div>
        <CountrySelect id="ship-to" label={i18n.t('Deliver to')} value={shipTo} destinations={destinations ?? []} onChange={setCountry} />
        {refused && shipTo && <p id="export-problem" role="alert">{closed ? closedNote(shipTo) : quote?.tooHeavy ? tooHeavyNote(shipTo)
          : i18n.t('Some products cannot be shipped to {country}. Remove them or choose another country.', { country: countryName(shipTo) })}</p>}
        {quoteFailed && <p id="quote-problem" role="alert">{i18n.t('Failed to load data')}{' '}
          <button type="button" className="min-h-11 underline" onClick={retryQuote}>{i18n.t('Retry')}</button></p>}
        {priced && <ExportNotice quote={quote} total={total + fee} />}
        <DeliveryEstimate abroad={shipTo && (estimate ?? null)} />
        <CartPriceNotice {...prices} />
        <OrderAction total={priced ? Math.round((total + fee) * 1000) / 1000 : total}>
          {checkoutDisabled ? <button type="button" className="g1-buy" disabled aria-describedby={refused ? 'export-problem' : quoteFailed ? 'quote-problem' : undefined}>{i18n.t('Checkout')} <ShopIcon name="arrow" /></button>
            : <Link className="g1-buy" to="/checkout" onClick={event => rememberShopLink(event, key, 'checkout')}
            ref={node => restoreShopFocus(node, key, 'checkout')}>{prices.shortage ? i18n.t('Check payment status') : i18n.t('Checkout')} <ShopIcon name="arrow" /></Link>}
        </OrderAction>
      </aside>
    </div>}
  </div>
}
