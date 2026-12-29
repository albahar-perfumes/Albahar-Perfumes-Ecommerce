import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { getCategories, getProductPage, getProductVariants, HttpError } from '../lib/api'
import { useCart } from '../contexts/CartContext'
import { useLocale } from '../contexts/LocaleContext'
import { useAuth } from '../contexts/AuthContext'
import type { Category, Product, Variant } from '../lib/types'
import { shopImages } from '../lib/shopImages'
import { productUrl, rememberShopLink, restoreShopFocus } from '../lib/shopNavigation'
import { buyNowUrl, positiveInt } from '../lib/buyNow'
import { recordProductView } from '../lib/recentlyViewed'
import { holdStill } from '../lib/holdStill'
import { loadedProducts, served, servedNow } from '../lib/loadedProducts'
import { oilVolume } from '../lib/oilVolume'
import { ProductCard } from '../components/ProductCard'
import { PaymentBadges } from '../components/PaymentBadges'
import { HomeDepartments } from '../components/HomeDepartments'
import { GiftContext } from '../components/useShopDepartments'
import { Seo } from '../components/Seo'
import { ReviewForm, Stars } from '../components/ReviewForm'
import { ReviewList } from '../components/ReviewList'
import { Price } from '../components/Price'
import { WhatsAppButton } from '../components/WhatsAppButton'
import { productWhatsAppMessage } from '../lib/productWhatsApp'
import { ProductGallery } from '../components/shop/ProductGallery'
import { Breadcrumbs } from '../components/shop/Breadcrumbs'
import { ProductInformation } from '../components/shop/ProductInformation'
import { ProductDocuments } from '../components/shop/ProductDocuments'
import { formatKWD } from '../lib/pricing'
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
  const [loaded] = useState(() => loadedProducts.get(slug))
  const [data, setData] = useState<{ product: Product; variants: Variant[] } | undefined>(loaded)
  // Remembered products keep the page at its height, but only the API or a page just served can confirm what is for sale.
  const [confirmed, setConfirmed] = useState(servedNow && loaded === served)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const quantity = positiveInt(params.get('quantity')) ?? 1
  const [added, setAdded] = useState(false)
  // Keep the loaded department path in place while revalidating the product's category.
  const departments = useOutletContext<Category[] | undefined>()
  const [categories = departments ?? [], setCategories] = useState<Category[]>()
  const { giftUrl, discovery } = useContext(GiftContext)
  const [shareNotice, setShareNotice] = useState('')
  const reviews = useRef<HTMLHeadingElement>(null)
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
    // At the end of the loading page there is only the footer to read. The page gets its new height above it.
    const settle = (update: () => void) => holdStill(document.querySelector('.store-footer'), update)
    // Either request can find that the product is gone, also after the other one has failed.
    const checkGone = (e: unknown) => {
      if (!ac.signal.aborted && e instanceof HttpError && e.status === 404) settle(() => {
        setData(undefined)
        setFailed(true)
      })
      throw e
    }
    Promise.all([
      getProductPage(slug, ac.signal).catch(checkGone), getProductVariants(slug, ac.signal).catch(checkGone),
    ]).then(([p, sizes]) => {
      if (ac.signal.aborted) return
      if (!Array.isArray(sizes) || (p.has_variants && !sizes.length) || sizes.some(v => v.product_id != null && v.product_id !== p.id)) {
        settle(() => {
          setConfirmed(false)
          setFailed(true)
        })
        return
      }
      const retried = document.activeElement?.closest('.g1-product-failed')
      settle(() => {
        setData({ product: p, variants: sizes })
        setConfirmed(true)
      })
      // The focused Retry button is gone. Continue at the product's own controls.
      if (retried) document.querySelector<HTMLElement>('.g1-buy:enabled, .g1-detail-actions a')?.focus()
    }).catch(() => { if (!ac.signal.aborted) settle(() => setFailed(true)) })
    return () => { ac.abort(); clearTimeout(addedTimer.current) }
  }, [slug, attempt])

  useEffect(() => {
    // The browser can bring back the whole page as it was left, without loading it again.
    function recheck(event: PageTransitionEvent) {
      if (!event.persisted) return
      setConfirmed(false)
      retry()
    }
    window.addEventListener('pageshow', recheck)
    return () => window.removeEventListener('pageshow', recheck)
  }, [])

  useEffect(() => {
    // A copy, because only the first visit may trust the served product without asking the API.
    if (data) loadedProducts.set(slug, { ...data })
    else loadedProducts.delete(slug)
  }, [slug, data])

  const viewedId = price != null ? product?.id : undefined
  useLayoutEffect(() => {
    if (viewedId) recordProductView(viewedId)
  }, [viewedId])

  const { id, sku, related = [] } = product ?? {}
  const sizeName = selected?.name_en
  // Depend on values, because a refresh that changes nothing is not another view.
  useEffect(() => {
    if (!id || !sku || price == null) return
    metaPixel.viewContent(name, sku, price)
    ga4.viewItem({ item_id: String(id), item_name: name, price, ...(sizeName ? { item_variant: sizeName } : {}) })
  }, [id, sku, sizeName, name, price])

  useEffect(() => {
    // Remove the static copy once the client takes over the product metadata.
    document.querySelector('script[data-prerendered-product]')?.remove()
  }, [])

  useEffect(() => {
    const ac = new AbortController()
    getCategories(ac.signal).then(rows => { if (!ac.signal.aborted) setCategories(rows) })
      .catch(e => { if (!ac.signal.aborted) console.error('Category fetch failed', e) })
    return () => ac.abort()
  }, [attempt])

  function retry() {
    setFailed(false)
    setAttempt(n => n + 1)
  }

  // Each state has its own key. With reduced motion, a reused element would keep its old padding for one more frame.
  // This page also stays during another try, so that Retry keeps its place and its focus.
  // Firefox leaves a link that Tab reaches where it is if any part of it shows. The bar can cover the rest.
  if (!data && (failed || attempt > 0)) return <div key="failed" className="g1-shop g1-detail g1-product-failed" onFocus={e => {
    if (e.target.matches('a:focus-visible')) e.target.scrollIntoView({ block: 'nearest' })
  }}>
    <div ref={measurePurchaseBar} className="g1-purchase-actions">
      <p role="alert" className={failed ? 'text-destructive' : undefined}>{failed ? i18n.t('Failed to load product') : i18n.t('Loading...')}</p>
      <button type="button" className="g1-buy" aria-disabled={!failed || undefined} onClick={() => {
        if (!failed) return
        // The product starts at the top, so go there now and not when it arrives.
        window.scrollTo(0, 0)
        retry()
      }}>{i18n.t('Retry')}</button>
    </div>
    <HomeDepartments giftUrl={giftUrl} giftLoading={discovery === undefined} />
  </div>
  if (!product || price == null) return <div key="loading" className="g1-shop g1-product-loading" role="status" aria-label={i18n.t('Loading...')}>
    <div className="g1-detail" aria-hidden="true">
      <div className="shop-trail" />
      <div className="g1-spread"><div className="g1-gallery"><div className="g1-gallery-main" /></div><div className="g1-purchase" /></div>
    </div>
  </div>

  const refreshFailed = failed && !confirmed
  const reviewCount = product.review_count ?? 0
  const offer = selected?.price != null ? selected : product
  const discount = offer.list_price && offer.list_price > price ? Math.round((1 - price / offer.list_price) * 100) : 0
  const average = reviewCount > 0 ? product.rating_average ?? 0 : 0
  const reviewsLabel = i18n.t('{count, plural, one {# review} other {# reviews}}', { count: reviewCount })
  const size = selected ? (locale === 'ar' ? selected.name_ar : selected.name_en) : product.volume
  const label = [name, size].filter(Boolean).join(' · ')
  const inCart = items.find(item => item.product.id === product.id && item.variant?.id === selected?.id)?.quantity ?? 0
  const stock = selected?.stock ?? product.available_quantity
  const soldOut = !product.in_stock || (stock != null && stock <= 0)
  const count = soldOut ? 1 : Math.min(quantity, stock ?? Number.MAX_SAFE_INTEGER)
  const remaining = stock == null ? undefined : Math.max(0, stock - inCart)
  const cartFull = remaining != null && count > remaining
  const action = soldOut ? i18n.t('Out of Stock') : remaining === 0 ? i18n.t('Added to cart')
    : added ? i18n.t('Added!') : i18n.t('Add to Cart')
  const limitNotice = soldOut ? '' : remaining === 0 ? i18n.t('All available units are in your cart')
    : cartFull ? i18n.t('You can add up to {qty} more to your cart.', { qty: remaining })
    : stock === count ? i18n.t('Only {qty} left in this size', { qty: stock }) : ''
  const category = categories.find(c => c.id === product.category_id)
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

  function select(quantity: number, variant = selected) {
    const next = new URLSearchParams(params)
    if (variant) next.set('variant', String(variant.id))
    if (quantity > 1) next.set('quantity', String(quantity))
    else next.delete('quantity')
    clearTimeout(addedTimer.current)
    setAdded(false)
    setShareNotice('')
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

  return <div key="product" className="g1-shop">
    <div className="g1-detail">
      <Seo title={metaTitle || name} description={(metaDescription || description)?.slice(0, 160)} image={productImageUrl}
        jsonLd={{ '@context': 'https://schema.org', '@type': 'Product', name, description: description?.slice(0, 300), image: productImageUrl,
          aggregateRating: average > 0 ? { '@type': 'AggregateRating', ratingValue: average, reviewCount } : undefined,
          brand: { '@type': 'Brand', name: 'Al Bahar Perfumes' }, offers: { '@type': 'Offer', price: price.toFixed(3), priceCurrency: 'KWD',
            availability: soldOut ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock', url: `${siteUrl}${offerUrl}` } }} />
      <Breadcrumbs categories={categories} category={category} current={{ name, to: productUrl(product.slug || slug) }}
        onBack={location.state?.shopBack ? () => navigate(-1) : undefined} />
      <div className="g1-spread">
        <ProductGallery product={product} name={name} />
        <div className="g1-purchase">
          <div className="g1-identity">
            <h1 className="g1-shop-title">{name}</h1>
            <p className="g1-specs">{[product.concentration, product.origin, !selected && size].filter(Boolean).join(' · ')}</p>
          </div>
          {description && description.length <= 180 && <p className="g1-intro" dir="auto">{description}</p>}
          <div className="g1-rating">
            {average > 0 && <><ShopIcon name="star" filled /><strong>{average.toFixed(1)}</strong></>}
            <Link to={{ search: location.search, hash: '#reviews' }} onClick={e => {
              // The router scrolls to the reviews but leaves keyboard focus on this link.
              if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) reviews.current?.focus({ preventScroll: true })
            }}>{average > 0 ? reviewsLabel : i18n.t('No ratings yet')}</Link>
          </div>
          <div className="g1-offer" role="status">
            <Price item={offer} />
            {discount > 0 && <span>{i18n.t('Save {percent}%', { percent: discount.toLocaleString(locale) })}</span>}
          </div>
          {variants.length > 0 && <fieldset className="g1-sizes">
            <legend><span>{i18n.t('Choose size')}</span>
              <span role="status">{soldOut ? i18n.t('Sold out') : <><ShopIcon name="check" />{i18n.t('In stock')}</>}</span>
            </legend>
            {variants.map(v => <button key={v.id} type="button" aria-pressed={selected?.id === v.id}
              onClick={() => select(Math.min(count, v.stock), v)}>
              <span>{locale === 'ar' ? v.name_ar : v.name_en}</span>
              <span className="sr-only"><Price item={v} /></span>{v.stock <= 0 && <small>{i18n.t('Sold out')}</small>}
            </button>)}
          </fieldset>}
          <div className="mobile-purchase g1-purchase-bar">
            <div className="g1-choice">
              <div>{i18n.t('Quantity')}<Quantity label={label} value={count} max={soldOut ? 1 : stock} onChange={select} /></div>
              <div role="status">{i18n.t('Subtotal')}<bdi dir="ltr">{formatKWD(price * count)}</bdi></div>
            </div>
            <div ref={measurePurchaseBar} className="g1-purchase-actions">
              {refreshFailed && <p role="alert">{i18n.t('Failed to load product')}</p>}
              <button type="button" className="g1-buy" disabled={!refreshFailed && (soldOut || cartFull)}
                aria-disabled={(!confirmed && !refreshFailed) || undefined} aria-label={refreshFailed ? undefined : `${action}: ${label}`}
                onClick={() => {
                  if (refreshFailed) return retry()
                  if (!confirmed) return
                  addItem({ ...product, details: undefined, documents: undefined, related: undefined, reviews: undefined }, selected, count)
                  setAdded(true)
                  clearTimeout(addedTimer.current)
                  addedTimer.current = setTimeout(() => setAdded(false), 1600)
                }}>
                {refreshFailed ? i18n.t('Retry') : <><ShopIcon name={added ? 'check' : 'bag'} /> {action}</>}
              </button>
              {!soldOut && !refreshFailed && <Link className="g1-text-link" to={buyNowUrl(product.id, count, selected?.id)}
                aria-disabled={!confirmed || undefined} onAuxClick={e => { if (!confirmed) e.preventDefault() }}
                onClick={e => {
                  if (confirmed) rememberShopLink(e, location.key, 'buy-now')
                  else e.preventDefault()
                }}
                ref={node => restoreShopFocus(node, location.key, 'buy-now')}>
                <span>{i18n.t('Buy Now')}<small>{i18n.t('This item only')}</small></span><ShopIcon name="arrow" />
              </Link>}
            </div>
            {limitNotice && <p className="g1-limit" role="status">{limitNotice}</p>}
            <span className="sr-only" role="status">{!confirmed && !failed ? i18n.t('Loading...') : added && i18n.t('Added to cart')}</span>
            <div className="g1-product-chat"><WhatsAppButton product={{
              label: soldOut ? i18n.t('Ask about availability') : i18n.t('Order on WhatsApp'),
              message: confirmed ? productWhatsAppMessage({ label, price, quantity: count, url, soldOut }) : undefined,
            }} /></div>
          </div>
          <div className="g1-detail-actions">
            {compare && <Link className="g1-text-link" to={`/?compare=${product.id}#compare`}>{i18n.t('Compare this oil')} <ShopIcon name="arrow" /></Link>}
            <Link className="g1-text-link" to={categoryLink}>{categoryName} <ShopIcon name="arrow" /></Link>
            <button type="button" className="g1-text-link" onClick={share}>{i18n.t('Share')}</button>
          </div>
          <span role="status">{shareNotice}</span>
        </div>
      </div>
      <ProductInformation details={product.details} name={name} description={description && description.length > 180 ? description : undefined} />
      <ProductDocuments documents={product.documents} />
      <div className="g1-payments">
        <div><p>{i18n.t('Accepted Payments')}</p><PaymentBadges /></div>
        <picture><source srcSet="/imgs/trust-badges.webp" type="image/webp" />
          <img src="/imgs/trust-badges.png" alt={i18n.t('Secure payments, 100% premium quality and 24/7 customer support')} loading="lazy" width="1611" height="724" /></picture>
      </div>
      <section id="reviews" className="g1-reviews">
        <h2 ref={reviews} tabIndex={-1} className="w-fit">{i18n.t('Customer Reviews')}</h2>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-6 lg:gap-8">
          <div>
            <ReviewForm key={`${user?.id}:${product.id}`} productId={product.id} productName={name} />
            {average > 0 && <div className="g1-rating"><strong>{average.toFixed(1)}</strong><div aria-hidden="true"><Stars rating={Math.round(average)} size="sm" /></div>
              {reviewsLabel}</div>}
          </div>
          <ReviewList reviews={product.reviews} />
        </div>
      </section>
      {related.length > 0 && <section className="g1-related">
        <h2>{i18n.t('You May Also Like')}</h2>
        <div className="g1-product-grid">{related.map(p => <ProductCard key={p.id} product={p} stale={!confirmed} />)}</div>
      </section>}
    </div>
  </div>
}
