import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getProducts } from '../lib/api'
import { useCart } from '../contexts/CartContext'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import type { Product } from '../lib/types'
import { ProductImage } from '../components/ProductImage'
import { PageState } from '../components/PageState'
import { Seo } from '../components/Seo'
import { Price } from '../components/Price'
import { i18n } from '@lingui/core'

export function ServicesPage() {
  useLingui()
  const { locale } = useLocale()
  const { addItem } = useCart()
  const [services, setServices] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const ac = new AbortController()
    getProducts({ category_slug: 'services' }, ac.signal).then((r) => setServices(r ?? [])).catch((e) => {
      if (e?.name === 'AbortError') return
      console.error('Services fetch failed', e)
      setError(i18n.t('Failed to load services'))
    }).finally(() => setLoading(false))
    return () => ac.abort()
  }, [])

  return (
    <>
      {loading ? (
        <div className="max-w-7xl mx-auto px-4 py-12" aria-hidden="true">
          <div className="h-9 w-40 rounded animate-pulse bg-border/60 mb-2" />
          <div className="h-5 w-64 rounded animate-pulse bg-border/60 mb-10" />
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="rounded-md overflow-hidden bg-surface-raised border border-border">
                <div className="aspect-[16/9] animate-pulse bg-border/60" />
                <div className="p-6">
                  <div className="h-6 w-3/4 rounded animate-pulse bg-border/60 mb-2" />
                  <div className="h-4 rounded animate-pulse bg-border/60 mb-4" />
                  <div className="h-9 w-28 rounded animate-pulse bg-border/60" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <PageState error={error}>
          <div className="max-w-7xl mx-auto px-4 py-12">
            <Seo title={i18n.t('Services')} description={i18n.t('Professional perfume compliance and certification services in Kuwait')} />
            <h1 className="text-3xl font-medium mb-2">{i18n.t('Services')}</h1>
            <p className="text-ink-muted mb-10 max-w-2xl">
              {i18n.t('Professional compliance and certification services for perfume brands. Get allergen reports, safety sheets, IFRA certificates, and more.')}
            </p>

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
              {services.map((service) => (
                <Link
                  key={service.id}
                  to={`/products/${service.slug}`}
                  className="rounded-md overflow-hidden bg-surface-raised hover:shadow-[0_2px_8px_oklch(0_0_0/0.08)] transition-shadow duration-200 group"
                >
                  <div className="aspect-[16/9] bg-surface">
                    <ProductImage images={service.images} alt={locale === 'ar' ? service.name_ar : service.name_en} />
                  </div>
                  <div className="p-6">
                    <h2 className="text-xl font-semibold font-display mb-2 group-hover:text-primary transition-colors">{locale === 'ar' ? service.name_ar : service.name_en}</h2>
                    <p className="text-sm text-ink-muted leading-relaxed mb-4 line-clamp-3">
                      {locale === 'ar' ? service.description_ar : service.description_en}
                    </p>
                    <p className="text-primary-text font-bold text-lg mb-4"><Price item={service} /></p>
                    <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); addItem(service) }} className="inline-block px-4 py-2.5 bg-[var(--color-primary-button)] text-white rounded-md hover:brightness-110 active:scale-[0.98] transition-transform duration-200 ease-out text-sm cursor-pointer">{i18n.t('Add to Cart')}</button>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </PageState>
      )}
    </>
  )
}
