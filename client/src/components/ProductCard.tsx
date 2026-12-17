import { Link } from 'react-router-dom'
import { memo } from 'react'
import type { Product } from '../lib/types'
import { useLocale } from '../contexts/LocaleContext'
import { ProductImage } from './ProductImage'
import { formatKWD } from '../lib/pricing'

interface ProductCardProps {
  product: Product
  priority?: boolean
  heading?: 'h2' | 'h3'
}

export const ProductCard = memo(function ProductCard({ product, priority, heading: Heading = 'h3' }: ProductCardProps) {
  const { locale } = useLocale()
  return (
    <Link
      to={`/products/${product.slug}`}
      className="block bg-surface rounded-md p-3 sm:p-5 border border-border hover:shadow-[0_2px_8px_oklch(0_0_0/0.08)] hover:-translate-y-0.5 transition-shadow transition-transform duration-200 will-change-transform"
    >
      <div className="aspect-[3/4] rounded mb-2 overflow-hidden">
        <ProductImage images={product.images} alt={locale === 'ar' ? product.name_ar : product.name_en} soldOut={!product.in_stock} priority={priority} />
      </div>
      {/* Fixed 2-line name block keeps card heights consistent (and matches the loading skeleton). */}
      <Heading className="font-medium text-sm sm:text-base line-clamp-2 mb-1 leading-snug min-h-[max(40px,2lh)] sm:min-h-[max(44px,2lh)]">{locale === 'ar' ? product.name_ar : product.name_en}</Heading>
      <p className="text-primary-text font-bold text-sm sm:text-base">{formatKWD(product.price)}</p>
    </Link>
  )
})
