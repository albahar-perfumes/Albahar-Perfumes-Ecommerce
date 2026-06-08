import { Link } from 'react-router-dom'
import type { Product } from '../lib/types'
import { useLocale } from '../contexts/LocaleContext'
import { ProductImage } from './ProductImage'
import { formatKWD } from '../lib/pricing'

interface ProductCardProps {
  product: Product
}

export function ProductCard({ product }: ProductCardProps) {
  const { locale } = useLocale()
  return (
    <Link
      to={`/products/${product.slug}`}
      className="bg-surface-raised rounded-md p-6 hover:shadow-[0_2px_8px_oklch(0_0_0/0.08)] transition-all duration-200 animate-fade-in-up"
    >
      <div className="aspect-square bg-surface rounded mb-3 overflow-hidden">
        <ProductImage images={product.images} alt={locale === 'ar' ? product.name_ar : product.name_en} soldOut={product.stock === 0} />
      </div>
      <h3 className="font-semibold text-base truncate">{locale === 'ar' ? product.name_ar : product.name_en}</h3>
      <p className="text-primary font-bold text-base">{formatKWD(product.price)}</p>
    </Link>
  )
}
