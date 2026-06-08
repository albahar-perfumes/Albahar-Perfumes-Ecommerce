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
}

export function ProductSection({ title, products, linkTo, max = 4 }: ProductSectionProps) {
  useLingui()
  if (products.length === 0) return null
  const displayed = products.slice(0, max)
  return (
    <section className="max-w-7xl mx-auto px-4 py-12">
      <h2 className="text-2xl font-medium mb-6">{title}</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
        {displayed.map((product) => (
          <ProductCard key={product.id} product={product} />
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
