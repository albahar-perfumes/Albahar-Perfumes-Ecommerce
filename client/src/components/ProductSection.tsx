import { Link } from 'react-router-dom'
import { ProductCard } from './ProductCard'
import type { Product } from '../lib/types'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'
import { formatKWD } from '../lib/pricing'

interface ProductSectionProps {
  title: string
  products: Product[]
  linkTo?: string
  max?: number
  loading?: boolean
}

export function ProductSection({ title, products, linkTo, max = 4, loading }: ProductSectionProps) {
  useLingui()
  if (loading && products.length === 0) return (
    <section className="max-w-7xl mx-auto px-4 py-12 sm:py-20" aria-hidden="true">
      <div className="invisible text-3xl font-medium font-display mb-6">{title}</div>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
        {Array.from({ length: max }).map((_, i) => (
          <div key={i} className="bg-surface rounded-md p-3 sm:p-5 border border-border">
            <div className="aspect-[3/4] bg-surface-raised rounded mb-2" />
            <div className="text-sm sm:text-base leading-snug min-h-[max(40px,2lh)] sm:min-h-[max(44px,2lh)] mb-1">
              <div className="h-4 bg-surface-raised rounded w-3/4" />
            </div>
            <div className="relative font-bold text-sm sm:text-base">
              <span className="invisible">{formatKWD(100)}</span>
              <div className="absolute inset-y-0 w-1/2 bg-surface-raised rounded" />
            </div>
          </div>
        ))}
      </div>
      {linkTo && <div className="mt-8 invisible">{i18n.t('View All')}</div>}
    </section>
  )
  // Hide sections whose category is empty (e.g. Perfume Oils before the
  // client adds products) instead of showing a dead "No products found" block.
  if (products.length === 0) return null
  const displayed = products.slice(0, max)
  return (
    <section className="max-w-7xl mx-auto px-4 py-12 sm:py-20">
      <h2 className="text-3xl font-medium font-display mb-6">{title}</h2>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
        {displayed.map((product, i) => (
          <div key={product.id} className="animate-fade-in-up" style={{ animationDelay: `${i * 80}ms`, animationFillMode: 'backwards' }}>
            <ProductCard product={product} />
          </div>
        ))}
      </div>
      {linkTo && (
        <div className="text-center mt-8">
          <Link to={linkTo} className="text-primary-text hover:underline">{i18n.t('View All')}</Link>
        </div>
      )}
    </section>
  )
}
