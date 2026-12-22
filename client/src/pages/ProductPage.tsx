import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { getCategories, getProduct, getProductVariants, getProducts } from '../lib/api'
import { useCart } from '../contexts/CartContext'
import { useLocale } from '../contexts/LocaleContext'
import { useAuth } from '../contexts/AuthContext'
import type { Category, Product, Variant } from '../lib/types'
import { shopImages } from '../lib/shopImages'
import { productUrl } from '../lib/shopNavigation'
import { recordProductView } from '../lib/recentlyViewed'
import { oilVolume } from '../lib/oilVolume'
import { ProductCard } from '../components/ProductCard'
import { PaymentBadges } from '../components/PaymentBadges'
import { PageState } from '../components/PageState'
import { Seo } from '../components/Seo'
import { ReviewForm, Stars } from '../components/ReviewForm'
import { ReviewList } from '../components/ReviewList'
import { Price } from '../components/Price'
import { WhatsAppButton } from '../components/WhatsAppButton'
import { productWhatsAppMessage } from '../lib/productWhatsApp'
import { ProductGallery } from '../components/shop/ProductGallery'
import { Quantity } from '../components/shop/Quantity'
import { ShopIcon } from '../components/shop/ShopIcon'
import { metaPixel } from '../lib/metaPixel'
import { ga4 } from '../lib/ga4'
import { measurePurchaseBar } from '../lib/purchaseBar'
import '../components/shop/purchase.css'

export function ProductPage() {
  const { slug = '' } = useParams()
  return <ProductDetail key={slug} slug={slug} />
}

function ProductDetail({ slug }: { slug: string }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const { addItem, items } = useCart()
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState<{ product: Product; variants: Variant[] }>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [quantity, setQuantity] = useState(1)
  const [added, setAdded] = useState(false)
  const [category, setCategory] = useState<Category>()
  const [related, setRelated] = useState<Product[]>([])
  const [shareNotice, setShareNotice] = useState('')
  const addedTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const product = data?.product
  const variants = data?.variants ?? []
  const requested = params.getAll('variant')
  // A stale or malformed link must never select a size from a different product.
  const match = requested.length === 1 && variants.find(v => String(v.id) === requested[0])
  const selected = match || variants.find(v => v.stock > 0) || variants[0]
  const name = (locale === 'ar' ? product?.name_ar : product?.name_en) ?? ''
  const description = locale === 'ar' ? product?.description_ar : product?.description_en
  const price = selected?.price ?? product?.price

  useEffect(() => {
    const ac = new AbortController()
    Promise.all([getProduct(slug, ac.signal), getProductVariants(slug, ac.signal)]).then(([p, sizes]) => {
      if (ac.signal.aborted) return
      if (!Array.isArray(sizes) || (p.has_variants && !sizes.length) || sizes.some(v => v.product_id != null && v.product_id !== p.id)) {
        setFailed(true)
        return
      }
      setData({ product: p, variants: sizes })
    }).catch(() => { if (!ac.signal.aborted) setFailed(true) })
    return () => { ac.abort(); clearTimeout(addedTimer.current) }
  }, [slug, attempt])

  const viewedId = price != null ? product?.id : undefined
  useLayoutEffect(() => {
    if (viewedId) recordProductView(viewedId)
  }, [viewedId])

  useEffect(() => {
    if (!product || price == null) return
    metaPixel.viewContent(name, product.sku, price)
    ga4.viewItem({ item_id: String(product.id), item_name: name, price,
      ...(selected?.name_en ? { item_variant: selected.name_en } : {}) })
  }, [product, selected, name, price])

  useEffect(() => {
    // Remove the static copy once the client takes over the product metadata.
    document.querySelector('script[data-prerendered-product]')?.remove()
  }, [])

  useEffect(() => {
    if (!product?.category_id) return
    const ac = new AbortController()
    getCategories(ac.signal).then(rows => setCategory(rows.find(c => c.id === product.category_id)))
      .catch(e => { if (!ac.signal.aborted) console.error('Category fetch failed', e) })
    getProducts({ category: String(product.category_id), limit: '5' }, ac.signal)
      .then(rows => setRelated(rows.filter(p => p.id !== product.id).slice(0, 4)))
      .catch(e => { if (!ac.signal.aborted) console.error('Related products fetch failed', e) })
    return () => ac.abort()
  }, [product])

  if (failed) return <div className="g1-shop g1-detail text-center">
    <PageState error={i18n.t('Failed to load product')} />
    <button type="button" className="g1-text-link" onClick={() => { setFailed(false); setAttempt(n => n + 1) }}>{i18n.t('Retry')}</button>
  </div>
  if (!product || price == null) return <div className="g1-shop g1-detail min-h-screen" role="status" aria-label={i18n.t('Loading...')}>
    <div className="g1-spread" aria-hidden="true"><div className="g1-piece-skeleton" /></div>
  </div>

  const reviewCount = product.review_count ?? 0
  const average = reviewCount > 0 ? product.rating_average ?? 0 : 0
  const reviewsLabel = i18n.t('{count, plural, one {# review} other {# reviews}}', { count: reviewCount })
  const size = selected ? (locale === 'ar' ? selected.name_ar : selected.name_en) : product.volume
  const label = [name, size].filter(Boolean).join(' · ')
  const inCart = items.find(item => item.product.id === product.id && item.variant?.id === selected?.id)?.quantity ?? 0
  const max = selected ? Math.max(0, selected.stock - inCart) : undefined
  const soldOut = !product.in_stock || (selected != null && selected.stock <= 0)
  const unavailable = soldOut || max === 0
  const action = soldOut ? i18n.t('Out of Stock') : max === 0 ? i18n.t('Added to cart')
    : added ? i18n.t('Added!') : i18n.t('Add to Cart')
  const count = unavailable ? 1 : max == null ? quantity : Math.min(quantity, max)
  const limitNotice = !soldOut && max === 0 ? i18n.t('All available units are in your cart')
    : !unavailable && max === count ? i18n.t('Only {qty} left in this size', { qty: max }) : ''
  const categoryName = (locale === 'ar' ? category?.name_ar : category?.name_en) || i18n.t('Products')
  const categoryLink = category ? `/products?category_slug=${encodeURIComponent(category.slug)}` : '/products'
  const compare = category && ['oud-oils', 'flower-oils', 'musk-oils'].includes(category.slug) &&
    variants.length <= 1 && selected?.id === product.single_variant?.id && oilVolume(product)
  const siteUrl = import.meta.env.VITE_SITE_URL || 'https://albaharperfumes.com'
  const image = shopImages(product.images)[0]
  const productImageUrl = image ? `${siteUrl}${image}` : undefined
  const offerUrl = productUrl(product.slug || slug, selected?.id)
  const url = new URL(offerUrl, window.location.origin).href
  const metaTitle = locale === 'ar' ? product.meta_title_ar : product.meta_title_en
  const metaDescription = locale === 'ar' ? product.meta_description_ar : product.meta_description_en

  function selectSize(variant: Variant) {
    const next = new URLSearchParams(params)
    next.set('variant', String(variant.id))
    clearTimeout(addedTimer.current)
    setAdded(false)
    setShareNotice('')
    setQuantity(Math.max(1, Math.min(quantity, variant.stock)))
    // A second tap must use the new size and quantity even before the next paint.
    setParams(next, { replace: true, preventScrollReset: true, state: location.state, flushSync: true })
  }

  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: name, url })
      else { await navigator.clipboard.writeText(url); setShareNotice(i18n.t('Link copied!')) }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) setShareNotice(url)
    }
  }

  return <div className="g1-shop">
    <div className="g1-detail">
      <Seo title={metaTitle || name} description={(metaDescription || description)?.slice(0, 160)} image={productImageUrl}
        jsonLd={{ '@context': 'https://schema.org', '@type': 'Product', name, description: description?.slice(0, 300), image: productImageUrl,
          aggregateRating: average > 0 ? { '@type': 'AggregateRating', ratingValue: average, reviewCount } : undefined,
          brand: { '@type': 'Brand', name: 'Al Bahar Perfumes' }, offers: { '@type': 'Offer', price: price.toFixed(3), priceCurrency: 'KWD',
            availability: soldOut ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock', url: `${siteUrl}${offerUrl}` } }} />
      <div className="g1-detail-head">
        {location.state?.shopBack ? <button type="button" aria-label={i18n.t('Back')} onClick={() => navigate(-1)}><ShopIcon name="arrow" /></button>
          : <Link aria-label={i18n.t('Browse Products')} to={categoryLink}><ShopIcon name="arrow" /></Link>}
        <Link to={categoryLink}>{categoryName}</Link>
      </div>
      <div className="g1-spread">
        <ProductGallery product={product} name={name} />
        <div className="g1-purchase">
          <h1 className="g1-shop-title">{name}</h1>
          {(product.origin || product.concentration) && <p className="g1-specs" dir="auto">
            {[product.origin, product.concentration].filter(Boolean).join(' · ')}
          </p>}
          {average > 0 && <div className="g1-rating"><strong>{average.toFixed(1)}</strong><Stars rating={Math.round(average)} size="sm" />
            <a href="#reviews">{reviewsLabel}</a></div>}
          {description && description.length <= 180 && <p className="g1-specs" dir="auto">{description}</p>}
          {variants.length > 0 && <div className="g1-sizes" role="group" aria-label={i18n.t('Size / Quantity')}>
            {variants.map(v => <button key={v.id} type="button" aria-pressed={selected?.id === v.id}
              onClick={() => selectSize(v)}>
              <span>{locale === 'ar' ? v.name_ar : v.name_en}</span>
              <Price item={v} />{v.stock <= 0 && <span>{i18n.t('Sold out')}</span>}
            </button>)}
          </div>}
          <div ref={measurePurchaseBar} className="mobile-purchase g1-purchase-bar">
            <div className="g1-choice">
              {selected ? <span className="g1-selected-size">
                {variants.map(v => <bdi key={v.id} className={v.id === selected.id ? undefined : 'invisible'}>
                  {locale === 'ar' ? v.name_ar : v.name_en}
                </bdi>)}
              </span> : size && <bdi>{size}</bdi>}
              <Quantity label={label} value={count} max={unavailable ? 1 : max} onChange={setQuantity} />
              <div className="g1-price" role="status"><Price item={selected?.price != null ? selected : product} quantity={count} /></div>
            </div>
            <div className="g1-purchase-actions">
              <button type="button" className="g1-buy" disabled={unavailable} aria-label={`${action}: ${label}`}
                onClick={() => {
                  addItem(product, selected, count)
                  setAdded(true)
                  clearTimeout(addedTimer.current)
                  addedTimer.current = setTimeout(() => setAdded(false), 1600)
                }}>
                {action} <ShopIcon name={added ? 'check' : 'bag'} />
              </button>
              <WhatsAppButton product={{
                label: soldOut ? i18n.t('Ask about availability') : i18n.t('Order on WhatsApp'),
                message: productWhatsAppMessage({ label, price, quantity: count, url, soldOut }),
              }} />
            </div>
            {selected && <p className="g1-limit" role="status">{limitNotice}</p>}
            <span className="sr-only" role="status">{added && i18n.t('Added to cart')}</span>
          </div>
          <div className="g1-detail-actions">
            {compare && <Link className="g1-text-link" to={`/?compare=${product.id}#compare`}>{i18n.t('Compare this oil')} <ShopIcon name="arrow" /></Link>}
            <Link className="g1-text-link" to={categoryLink}>{categoryName} <ShopIcon name="arrow" /></Link>
            <button type="button" className="g1-text-link" onClick={share}>{i18n.t('Share')}</button>
          </div>
          <span role="status">{shareNotice}</span>
        </div>
      </div>
      {description && description.length > 180 && <details className="g1-description" open>
        <summary>{i18n.t('Description')}</summary><p dir="auto">{description}</p>
      </details>}
      <div className="g1-payments">
        <div><p>{i18n.t('Accepted Payments')}</p><PaymentBadges /></div>
        <picture><source srcSet="/imgs/trust-badges.webp" type="image/webp" />
          <img src="/imgs/trust-badges.png" alt={i18n.t('Trust badges')} loading="lazy" width="1611" height="724" /></picture>
      </div>
      <section id="reviews" className="g1-reviews">
        <h2>{i18n.t('Customer Reviews')}</h2>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-6 lg:gap-8">
          <div>
            <ReviewForm key={user?.id} productId={product.id} productName={name} />
            {average > 0 && <div className="g1-rating"><strong>{average.toFixed(1)}</strong><Stars rating={Math.round(average)} size="sm" />
              {reviewsLabel}</div>}
          </div>
          <ReviewList productId={product.id} />
        </div>
      </section>
      {related.length > 0 && <section className="g1-related">
        <h2>{i18n.t('You May Also Like')}</h2>
        <div className="g1-product-grid">{related.map(p => <ProductCard key={p.id} product={p} />)}</div>
      </section>}
    </div>
  </div>
}
