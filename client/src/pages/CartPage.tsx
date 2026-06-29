import { Link } from 'react-router-dom'
import { Seo } from '../components/Seo'
import { useCart } from '../contexts/CartContext'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { itemPrice, formatKWD, cartKey } from '../lib/pricing'
import { ProductImage } from '../components/ProductImage'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

export function CartPage() {
  useLingui()
  const { locale } = useLocale()
  const { items, total, updateQuantity, removeItem } = useCart()

  if (items.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <Seo title={i18n.t('Cart')} description={i18n.t('Your shopping cart at {brand}', { brand: ALBAHAR_BRAND })} />
        <div className="text-6xl mb-6 text-ink-dim">🛍</div>
        <h1 className="text-2xl font-semibold font-display mb-2">{i18n.t('Your cart is empty')}</h1>
        <p className="text-ink-dim mb-8">{i18n.t('Discover our collection of premium oud, bakhoor, and musk oils.')}</p>
        <Link
          to="/products"
          className="inline-block bg-primary text-white px-8 py-3 rounded-md hover:bg-primary-hover active:scale-[0.98] transition-colors transition-transform duration-150 ease-out"
        >
          {i18n.t('Browse Products')}
        </Link>
      </div>
    )
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <Seo title={i18n.t('Cart')} description={i18n.t('Your shopping cart at {brand}', { brand: ALBAHAR_BRAND })} />
      <h1 className="text-2xl font-semibold font-display mb-6">{i18n.t('Your Cart')}</h1>
      <div className="space-y-4">
        {items.map((item) => (
          <div
            key={cartKey(item.product.id, item.variant?.id)}
            className="flex items-center gap-4 border border-border rounded-md p-4"
          >
            <div className="w-20 h-20 bg-neutral-subtle rounded shrink-0 overflow-hidden">
              <ProductImage images={item.product.images} alt={locale === 'ar' ? item.product.name_ar : item.product.name_en} />
            </div>
            <div className="flex-1">
              <h3 className="font-semibold break-words">{locale === 'ar' ? item.product.name_ar : item.product.name_en}</h3>
              {item.variant && (
                <p className="text-sm text-ink-dim">{locale === 'ar' ? item.variant.name_ar : item.variant.name_en}</p>
              )}
              <p className="text-primary font-bold">
                {formatKWD(itemPrice(item))}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => updateQuantity(item.product.id, item.variant?.id, item.quantity - 1)}
                className={`w-8 h-8 border rounded ${item.quantity <= 1 ? 'opacity-30 cursor-not-allowed' : ''}`}
                disabled={item.quantity <= 1}
                aria-label={i18n.t('Decrease quantity')}
              >
                -
              </button>
              <span className="w-8 text-center">{item.quantity}</span>
              <button
                type="button"
                onClick={() => updateQuantity(item.product.id, item.variant?.id, item.quantity + 1)}
                className="w-8 h-8 border rounded"
                aria-label={i18n.t('Increase quantity')}
              >
                +
              </button>
            </div>
            <button
              type="button"
              onClick={() => removeItem(item.product.id, item.variant?.id)}
              className="text-destructive hover:text-destructive/80"
              aria-label={i18n.t('Remove')}
            >
              {i18n.t('Remove')}
            </button>
          </div>
        ))}
      </div>
      <div className="border-t border-border mt-6 pt-6">
        <div className="flex justify-between text-xl font-bold">
          <span>{i18n.t('Total')}</span>
          <span>{formatKWD(total)}</span>
        </div>
        <Link
          to="/checkout"
          className="block text-center bg-primary text-white px-8 py-3 rounded-md mt-4 hover:bg-primary-hover active:scale-[0.98] transition-colors transition-transform duration-200 ease-out"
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
    </div>
  )
}
