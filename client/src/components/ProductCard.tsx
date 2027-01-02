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
  focusPrefix?: string
  /** Scroll to the link that regains focus, on pages that load after the scroll position is restored. */
  reveal?: boolean
  /** The price and stock may be old, so the card cannot add to the cart yet. */
  stale?: boolean
}

const desktopHover = '(min-width: 861px) and (hover: hover) and (pointer: fine) and (not (any-pointer: coarse))'

function CardSize({ value }: { value: string }) {
  const { i18n } = useLingui()
  // These catalogue values describe a product type, not a size.
  if (/^(set|document)$/i.test(value.trim())) return null
  const size = value.trim().match(/^((?:\p{Nd}+\s*[×x]\s*)?\p{Nd}+(?:[.٫]\p{Nd}+)?)\s*(ml|مل|gm?|غرام|غ|جم)$/iu)
  if (!size) return <bdi>{value}</bdi>
  return <bdi><bdi dir="ltr">{size[1]}</bdi> {/^(ml|مل)$/i.test(size[2]) ? i18n.t('ml') : i18n.t('g')}</bdi>
}

function CardRating({ product }: { product: Product }) {
  const { i18n } = useLingui()
  const { rating_average, review_count: count } = product
  if (!count || rating_average == null) return null
  const rating = rating_average.toFixed(1)
  return <span className="g1-piece-rating" role="img" aria-label={i18n.t('Rating: {rating} out of 5. Reviews: {count}', { rating, count })}>
    <ShopIcon name="star" filled /><bdi>{rating}</bdi> <bdi>({count})</bdi>
  </span>
}

export const ProductCard = memo(function ProductCard({ product, priority, heading: Heading = 'h3', variantId, size, focusPrefix = '', reveal, stale }: ProductCardProps) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { addItem } = useCart()
  const { key } = useLocation()
  const [added, setAdded] = useState(false)
  const [preview, setPreview] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const name = locale === 'ar' ? product.name_ar : product.name_en
  const [first, second] = shopImages(product.images)
  const url = productUrl(product.slug, variantId)
  const quick = product.has_variants === false && !variantId
  const volume = size || (quick ? product.volume : null)
  const detail = locale === 'ar' ? product.description_ar : product.description_en
  const link = (control: string) => ({
    to: url, state: { shopBack: true },
    ref: (node: HTMLAnchorElement | null) => restoreShopFocus(node, key, focusPrefix + control, reveal),
    onClick: (event: React.MouseEvent<HTMLAnchorElement>) => rememberShopLink(event, key, focusPrefix + control),
  })
  return <article className="g1-piece">
    <Link {...link(url)} className="g1-piece-link" onPointerEnter={event => {
      if (second && event.pointerType === 'mouse' && window.matchMedia(desktopHover).matches) setPreview(true)
    }} onPointerLeave={() => setPreview(false)}>
      <div className="g1-piece-photo" onError={event => {
        if (event.target instanceof HTMLImageElement) event.target.hidden = true
      }}>
        <ShopPhoto key={first} src={first} priority={priority} />
        {preview && second && <ShopPhoto src={second} />}
      </div>
      <Heading className="g1-piece-title">{name}</Heading>
      {detail && <p className="g1-piece-notes" dir="auto">{detail}</p>}
      <div className="g1-piece-facts">
        <CardRating product={product} />
        {!product.in_stock ? <span className="g1-piece-state">{i18n.t('Sold Out')}</span>
          : volume ? <CardSize value={volume} />
          : !quick && <span className="g1-piece-state">{i18n.t('Choose size')}</span>}
      </div>
      <div className="g1-piece-price"><Price item={product} /></div>
    </Link>
    <SaveProduct id={product.id} name={name} />
    {product.in_stock && (quick ? <button type="button" className="g1-quick" disabled={stale} aria-label={i18n.t('Add {name} to cart', { name })}
      onClick={() => {
        const accepted = addItem(product)
        setAdded(accepted)
        clearTimeout(timer.current)
        if (accepted) timer.current = setTimeout(() => setAdded(false), 1600)
      }}><ShopIcon name={added ? 'check' : 'plus'} /></button>
      : <Link {...link(`size-${url}`)} className="g1-quick" aria-label={i18n.t('Choose size for {name}', { name })}><ShopIcon name="arrow" /></Link>)}
    <span className="sr-only" role="status">{added && i18n.t('Added to cart')}</span>
  </article>
})
