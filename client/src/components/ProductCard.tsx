import { memo, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import type { Product } from '../lib/types'
import { useLocale } from '../contexts/LocaleContext'
import { useCart } from '../contexts/CartContext'
import { shopImages } from '../lib/shopImages'
import { productUrl, rememberShopLink, restoreShopFocus } from '../lib/shopNavigation'
import { Price } from './Price'
import { SaveProduct } from './shop/SaveProduct'
import { ShopIcon } from './shop/ShopIcon'
import { ShopPhoto } from './shop/ShopPhoto'
import './shop/catalogue.css'

interface ProductCardProps {
  product: Product
  priority?: boolean
  heading?: 'h2' | 'h3'
  variantId?: number | null
  size?: string | null
}

export const ProductCard = memo(function ProductCard({ product, priority, heading: Heading = 'h3', variantId, size }: ProductCardProps) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { addItem } = useCart()
  const { key } = useLocation()
  const [added, setAdded] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const name = locale === 'ar' ? product.name_ar : product.name_en
  const [first, second] = shopImages(product.images)
  const url = productUrl(product.slug, variantId)
  const quick = product.has_variants === false && !variantId
  const detail = locale === 'ar' ? product.description_ar : product.description_en
  const link = (control: string) => ({
    to: url, state: { shopBack: true },
    ref: (node: HTMLAnchorElement | null) => restoreShopFocus(node, key, control),
    onClick: (event: React.MouseEvent<HTMLAnchorElement>) => rememberShopLink(event, key, control),
  })
  return <article className="g1-piece">
    <Link {...link(url)} className="g1-piece-link">
      <div className="g1-piece-photo">
        <ShopPhoto src={first} priority={priority} />
        {second && <ShopPhoto src={second} />}
      </div>
      <Heading className="g1-piece-title">{name}</Heading>
      {detail && <p className="g1-piece-notes" dir="auto">{detail}</p>}
      <div className="g1-piece-facts">
        <span>{!product.in_stock ? i18n.t('Sold Out') : size || (quick ? product.volume : i18n.t('Choose size'))}</span>
        <Price item={product} />
      </div>
    </Link>
    <SaveProduct id={product.id} name={name} />
    {product.in_stock && (quick ? <button type="button" className="g1-quick" aria-label={i18n.t('Add {name} to cart', { name })}
      onClick={() => {
        addItem(product)
        setAdded(true)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setAdded(false), 1600)
      }}><ShopIcon name={added ? 'check' : 'plus'} /></button>
      : <Link {...link(`size-${url}`)} className="g1-quick" aria-label={i18n.t('Choose size for {name}', { name })}><ShopIcon name="arrow" /></Link>)}
    <span className="sr-only" role="status">{added && i18n.t('Added to cart')}</span>
  </article>
})
