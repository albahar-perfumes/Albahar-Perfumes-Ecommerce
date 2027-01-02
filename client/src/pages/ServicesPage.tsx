import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { getServices } from '../lib/api/products'
import { useCart } from '../contexts/CartContext'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import type { Product } from '../lib/types'
import { shopImages } from '../lib/shopImages'
import { Button } from '../components/Button'
import { Seo } from '../components/Seo'
import { Price } from '../components/Price'
import { Skeleton } from '../components/Skeleton'
import { ShopPhoto } from '../components/shop/ShopPhoto'
import { ButtonLink, FormError, PageHead } from '../components/shop/ShopPage'
import { i18n } from '@lingui/core'

export function ServicesPage() {
  useLingui()
  const [services, setServices] = useState<Product[]>()
  const [error, setError] = useState('')

  useEffect(() => {
    const ac = new AbortController()
    getServices(ac.signal).then(list => {
      if (!ac.signal.aborted) setServices(list)
    }).catch(e => {
      if (ac.signal.aborted) return
      console.error('Services fetch failed', e)
      setError(i18n.t('Failed to load services'))
    })
    return () => ac.abort()
  }, [])

  return (
    <div className="shop-page">
      <Seo title={i18n.t('Services')} description={i18n.t('Professional perfume compliance and certification services in Kuwait')} />
      <PageHead title={i18n.t('Services')} intro={i18n.t('Safety reports, certificates and labels for perfume brands.')} />
      <div className="shop-list">
        {error ? <FormError>{error}</FormError> : services ? <ul className="shop-services">
          {services.map(service => <Service key={service.id} service={service} />)}
        </ul> : <>
          <p role="status" className="sr-only">{i18n.t('Loading...')}</p>
          <ul className="shop-services" aria-hidden="true">
            {Array.from({ length: 5 }, (_, i) => <li key={i}>
              <span className="shop-photo" />
              <div><h2><Skeleton /></h2><p><Skeleton /></p></div>
              <div className="shop-service-buy"><Skeleton /></div>
            </li>)}
          </ul>
        </>}
      </div>
    </div>
  )
}

function Service({ service }: { service: Product }) {
  const { locale } = useLocale()
  const { addItem } = useCart()
  const [added, setAdded] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const name = locale === 'ar' ? service.name_ar : service.name_en
  const url = `/products/${service.slug}`
  const addLabel = added ? i18n.t('Added to cart') : i18n.t('Add to Cart')

  return <li>
    <span className="shop-photo"><ShopPhoto src={shopImages(service.images)[0]} size={160} /></span>
    <div>
      <h2><Link to={url}>{name}</Link></h2>
      <p>{locale === 'ar' ? service.description_ar : service.description_en}</p>
    </div>
    <div className="shop-service-buy">
      <strong><Price item={service} /></strong>
      {!service.in_stock ? <span className="shop-tag">{i18n.t('Sold Out')}</span>
        : service.has_variants ? <ButtonLink to={url} variant="secondary" aria-label={`${i18n.t('Choose size')}: ${name}`}>{i18n.t('Choose size')}</ButtonLink>
        : <Button type="button" variant="secondary" className="shop-button" aria-label={`${addLabel}: ${name}`} onClick={() => {
          const accepted = addItem(service)
          setAdded(accepted)
          clearTimeout(timer.current)
          if (accepted) timer.current = setTimeout(() => setAdded(false), 1600)
        }}>{addLabel}</Button>}
      <span className="sr-only" role="status">{added && i18n.t('Added to cart')}</span>
    </div>
  </li>
}
