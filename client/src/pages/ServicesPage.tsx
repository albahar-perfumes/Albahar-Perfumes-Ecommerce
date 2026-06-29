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
import { formatKWD } from '../lib/pricing'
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
    getProducts({ category_slug: 'services' }, ac.signal).then((r: any) => setServices(r.data || r)).catch((e) => {
      if (e?.name === 'AbortError') return
      console.error('Services fetch failed', e)
      setError(i18n.t('Failed to load services'))
    }).finally(() => setLoading(false))
    return () => ac.abort()
  }, [])

  return (
    <PageState loading={loading} error={error}>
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
                <p className="text-primary font-bold text-lg mb-4">{formatKWD(service.price)}</p>
                <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); addItem(service) }} className="inline-block px-4 py-2 bg-primary text-white rounded-md hover:bg-primary-hover active:scale-[0.98] transition-colors transition-transform duration-200 ease-out text-sm cursor-pointer">{i18n.t('Add to Cart')}</button>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </PageState>
  )
}
