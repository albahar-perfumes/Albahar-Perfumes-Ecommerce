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
      <div className="h-9 mb-6" aria-hidden="true" />
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
        {Array.from({ length: max }).map((_, i) => (
          <div key={i} className="bg-surface rounded-md p-3 sm:p-5 border border-border" aria-hidden="true">
            <div className="aspect-[3/4] bg-surface-raised rounded mb-2" />
            <div className="h-[40px] sm:h-[44px] mb-1">
              <div className="h-4 bg-surface-raised rounded w-3/4" />
            </div>
            <div className="h-5 sm:h-6 bg-surface-raised rounded w-1/2" />
          </div>
        ))}
      </div>
      {linkTo && <div className="mt-8 h-[1.6em]" aria-hidden="true" />}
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
