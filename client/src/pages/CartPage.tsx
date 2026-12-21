import { useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { Seo } from '../components/Seo'
import { useCart } from '../contexts/CartContext'
import { measurePurchaseBar } from '../lib/purchaseBar'
import { useLocale } from '../contexts/LocaleContext'
import { formatKWD, cartKey, itemPrice } from '../lib/pricing'
import { CartPriceNotice, Price } from '../components/Price'
import { useCartPrices } from '../hooks/useCartPrices'
import { ALBAHAR_BRAND } from '../lib/config'
import { shopImages } from '../lib/shopImages'
import { productUrl, rememberShopLink, restoreShopFocus } from '../lib/shopNavigation'
import { Quantity } from '../components/shop/Quantity'
import { ShopIcon } from '../components/shop/ShopIcon'
import { ShopPhoto } from '../components/shop/ShopPhoto'
import '../components/shop/purchase.css'

export function CartPage() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { items, total, updateQuantity, removeItem } = useCart()
  const { key } = useLocation()
  const prices = useCartPrices()
  const heading = useRef<HTMLHeadingElement>(null)
  const rows = useRef(new Map<string, HTMLAnchorElement>())
  return <div className="g1-shop">
    <Seo title={i18n.t('Cart')} description={i18n.t('Your shopping cart at {brand}', { brand: ALBAHAR_BRAND })} />
    <div className="g1-cart">
      <div className="g1-cart-head"><h1 className="g1-shop-title" ref={heading} tabIndex={-1}>{i18n.t('Your Cart')}</h1></div>
      <CartPriceNotice {...prices} />
      {items.length === 0 ? <div className="g1-empty-cart">
        <ShopIcon name="bag" /><h2>{i18n.t('Your cart is empty')}</h2>
        <p>{i18n.t('Discover our collection of premium oud, incense, and musk oils.')}</p>
        <Link className="g1-buy" to="/products">{i18n.t('Browse Products')} <ShopIcon name="arrow" /></Link>
      </div> : <>
        <ul className="g1-cart-items">
          {items.map((item, index) => {
            const { product, variant } = item
            const name = locale === 'ar' ? product.name_ar : product.name_en
            const size = variant ? (locale === 'ar' ? variant.name_ar : variant.name_en) : product.volume
            const label = [name, size].filter(Boolean).join(' · ')
            const id = cartKey(product.id, variant?.id)
            return <li key={id} className="g1-cart-item">
              <Link to={productUrl(product.slug || String(product.id), variant?.id)} state={{ shopBack: true }}
                className="g1-cart-product" aria-label={label} onClick={e => rememberShopLink(e, key, id)} ref={el => {
                  if (el) rows.current.set(id, el); else rows.current.delete(id)
                  restoreShopFocus(el, key, id)
                }}>
                <span className="g1-cart-photo"><ShopPhoto src={shopImages(product.images)[0]} size={96} /></span>
                <span><strong>{name}</strong>{size && <bdi>{size}</bdi>}</span>
              </Link>
              <div className="g1-price">
                {items.length === 1 && item.quantity > 1 && <span className="g1-unit">{i18n.t('Unit price')}</span>}
                <Price item={{ price: itemPrice(item), list_price: (variant ?? product).list_price }} quantity={items.length === 1 ? 1 : item.quantity} />
              </div>
              <Quantity label={label} value={item.quantity} max={variant?.stock} onChange={v => updateQuantity(product.id, variant?.id, v)} />
              <button type="button" className="g1-remove" aria-label={`${i18n.t('Remove')}: ${label}`} onClick={() => {
                const next = items[index + 1] ?? items[index - 1]
                const target = next ? rows.current.get(cartKey(next.product.id, next.variant?.id)) : heading.current
                target?.focus({ preventScroll: true })
                removeItem(product.id, variant?.id)
              }}><ShopIcon name="remove" /></button>
            </li>
          })}
        </ul>
        <div className="g1-cart-summary mobile-purchase" ref={measurePurchaseBar}>
          <div className="g1-cart-total" aria-live="polite"><span>{i18n.t('Total')}</span><bdi dir="ltr">{formatKWD(total)}</bdi></div>
          <Link className="g1-buy" to="/checkout">
            <span className="hidden md:inline">{i18n.t('Proceed to Checkout')}</span><span className="md:hidden">{i18n.t('Checkout')}</span><ShopIcon name="arrow" />
          </Link>
        </div>
        <Link className="g1-text-link" to="/products">{i18n.t('Continue Shopping')} <ShopIcon name="arrow" /></Link>
      </>}
    </div>
  </div>
}
