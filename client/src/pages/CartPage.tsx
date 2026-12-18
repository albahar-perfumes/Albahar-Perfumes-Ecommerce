import { Link } from 'react-router-dom'
import { Seo } from '../components/Seo'
import { useCart } from '../contexts/CartContext'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { formatKWD, cartKey } from '../lib/pricing'
import { Price } from '../components/Price'
import { useCartPrices } from '../hooks/useCartPrices'
import { ProductImage } from '../components/ProductImage'
import { ALBAHAR_BRAND } from '../lib/config'
import { EmptyState } from '../components/EmptyState'
import { i18n } from '@lingui/core'

export function CartPage() {
  useLingui()
  const { locale } = useLocale()
  const { items, total, updateQuantity, removeItem } = useCart()
  const prices = useCartPrices()

  if (items.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16">
        <Seo title={i18n.t('Cart')} description={i18n.t('Your shopping cart at {brand}', { brand: ALBAHAR_BRAND })} />
        <EmptyState
          icon="🛍️"
          title={i18n.t('Your cart is empty')}
          description={i18n.t('Discover our collection of premium oud, incense, and musk oils.')}
          ctaText={i18n.t('Browse Products')}
          ctaTo="/products"
        />
      </div>
    )
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <Seo title={i18n.t('Cart')} description={i18n.t('Your shopping cart at {brand}', { brand: ALBAHAR_BRAND })} />
      <h1 className="text-2xl font-semibold font-display mb-6">{i18n.t('Your Cart')}</h1>
      {prices.notice && <p role="status" className="mb-4 text-primary-text">{prices.notice} {prices.failed && <button className="underline" onClick={prices.retryPrices}>{i18n.t('Retry')}</button>}</p>}
      <div className="space-y-4">
        {items.map((item) => (
          <div
            key={cartKey(item.product.id, item.variant?.id)}
            className="flex items-center gap-3 border border-border rounded-md p-3"
          >
            <div className="w-16 h-16 bg-neutral-subtle rounded shrink-0 overflow-hidden">
              <ProductImage images={item.product.images} alt={locale === 'ar' ? item.product.name_ar : item.product.name_en} />
            </div>
            <div className="flex-1 min-w-0">
              <Link to={`/products/${item.product.slug}`} className="font-semibold break-words line-clamp-1 text-sm hover:text-primary">
                {locale === 'ar' ? item.product.name_ar : item.product.name_en}
              </Link>
              {item.variant && (
                <p className="text-xs text-ink-dim">{locale === 'ar' ? item.variant.name_ar : item.variant.name_en}</p>
              )}
              <p className="text-primary font-bold text-sm">
                <Price item={item.variant ?? item.product} />
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => updateQuantity(item.product.id, item.variant?.id, item.quantity - 1)}
                className={`w-9 h-9 inline-flex items-center justify-center border rounded text-sm ${item.quantity <= 1 ? 'opacity-30 cursor-not-allowed' : ''}`}
                disabled={item.quantity <= 1}
                aria-label={i18n.t('Decrease quantity')}
              >
                -
              </button>
              <span className="w-7 text-center text-sm">{item.quantity}</span>
              <button
                type="button"
                onClick={() => updateQuantity(item.product.id, item.variant?.id, item.quantity + 1)}
                className="w-9 h-9 inline-flex items-center justify-center border rounded text-sm"
                aria-label={i18n.t('Increase quantity')}
              >
                +
              </button>
            </div>
            <button
              type="button"
              onClick={() => removeItem(item.product.id, item.variant?.id)}
              className="w-9 h-9 inline-flex items-center justify-center text-destructive hover:text-destructive/80 text-sm shrink-0"
              aria-label={i18n.t('Remove')}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
      <div className="hidden md:block border-t border-border mt-6 pt-6">
        <div className="flex justify-between text-xl font-bold">
          <span>{i18n.t('Total')}</span>
          <span>{formatKWD(total)}</span>
        </div>
        <Link
          to="/checkout"
          className="block text-center bg-[var(--color-primary-button)] text-white px-8 py-3 rounded-md mt-4 hover:brightness-110 active:scale-[0.98] transition-transform duration-200 ease-out"
        >
          {i18n.t('Proceed to Checkout')}
        </Link>
        <Link
          to="/products"
          className="block text-center text-sm text-ink-dim hover:text-ink-muted mt-3"
        >
          {i18n.t('Continue Shopping')}
        </Link>
      </div>

      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-surface border-t border-border px-4 py-3 flex items-center gap-3">
        <div className="flex-1">
          <span className="text-xs text-ink-dim">{i18n.t('Total')}</span>
          <p className="text-primary font-bold text-lg leading-tight">{formatKWD(total)}</p>
        </div>
        <Link
          to="/checkout"
          className="bg-[var(--color-primary-button)] text-white px-6 py-3 rounded-md hover:brightness-110 active:scale-[0.98] transition-transform duration-200 ease-out text-sm font-semibold"
        >
          {i18n.t('Checkout')}
        </Link>
      </div>
      <div className="md:hidden h-16" />
    </div>
  )
}
