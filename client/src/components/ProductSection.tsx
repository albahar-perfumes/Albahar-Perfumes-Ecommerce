import { Link } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import type { Product } from '../lib/types'
import { ProductCard } from './ProductCard'
import { ShopIcon } from './shop/ShopIcon'

interface ProductSectionProps {
  title: string
  products: Product[]
  linkTo?: string
  max?: number
  loading?: boolean
}

export function ProductSection({ title, products, linkTo, max = 4, loading }: ProductSectionProps) {
  const { i18n } = useLingui()
  if (!loading && !products.length) return null
  return <section className="g1-shop">
    <div className="g1-collection">
      <div className="g1-collection-head">
        <h2 className="g1-shop-title">{title}</h2>
        {linkTo && <Link className="g1-text-link" to={linkTo}>{i18n.t('View All')} <ShopIcon name="arrow" /></Link>}
      </div>
      <div className="g1-product-grid" aria-busy={!!loading}>
        {!products.length ? Array.from({ length: max }, (_, i) => <div key={i} className="g1-piece-skeleton" aria-hidden="true" />)
          : products.slice(0, max).map(product => <ProductCard key={product.id} product={product} />)}
      </div>
    </div>
  </section>
}
