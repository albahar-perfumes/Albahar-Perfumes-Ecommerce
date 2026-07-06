import { Link } from 'react-router-dom'
import { ProductCard } from './ProductCard'
import type { Product } from '../lib/types'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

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
    <section className="max-w-7xl mx-auto px-4 py-12 sm:py-20">
      <h2 className="text-3xl font-medium font-display mb-6">{title}</h2>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
        {Array.from({ length: max }).map((_, i) => (
          <div key={i} className="bg-surface rounded-md p-6 animate-pulse">
            <div className="aspect-square bg-surface-raised rounded mb-3" />
            <div className="h-4 bg-surface-raised rounded w-3/4 mb-2" />
            <div className="h-4 bg-surface-raised rounded w-1/2" />
          </div>
        ))}
      </div>
    </section>
  )
  if (products.length === 0) return (
    <section className="max-w-7xl mx-auto px-4 py-12 sm:py-20">
      <h2 className="text-3xl font-medium font-display mb-6">{title}</h2>
      <p className="text-ink-dim text-sm">{i18n.t('No products found')}</p>
    </section>
  )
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
          <Link to={linkTo} className="text-primary hover:underline">{i18n.t('View All')}</Link>
        </div>
      )}
    </section>
  )
}
