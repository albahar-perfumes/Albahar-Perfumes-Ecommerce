import { Link } from 'react-router-dom'
import { memo } from 'react'
import type { Product } from '../lib/types'
import { useLocale } from '../contexts/LocaleContext'
import { ProductImage } from './ProductImage'
import { formatKWD } from '../lib/pricing'

interface ProductCardProps {
  product: Product
}

export const ProductCard = memo(function ProductCard({ product }: ProductCardProps) {
  const { locale } = useLocale()
  return (
    <Link
      to={`/products/${product.slug}`}
      className="block bg-surface rounded-md p-6 border border-border hover:shadow-[0_2px_8px_oklch(0_0_0/0.08)] hover:-translate-y-0.5 transition-shadow transition-transform duration-200 will-change-transform"
    >
      <div className="aspect-square rounded mb-3 overflow-hidden">
        <ProductImage images={product.images} alt={locale === 'ar' ? product.name_ar : product.name_en} soldOut={!product.in_stock} />
      </div>
      <h3 className="font-semibold text-base truncate">{locale === 'ar' ? product.name_ar : product.name_en}</h3>
      <p className="text-primary font-bold text-base">{formatKWD(product.price)}</p>
    </Link>
  )
})
