import { useEffect, useState, useRef } from 'react'
import { useParams } from 'react-router-dom'
import { getProduct, getProductVariants, getProducts, getReviews } from '../lib/api'
import { useCart } from '../contexts/CartContext'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import type { Product, Variant, Review } from '../lib/types'
import { getProductImages } from '../lib/images'
import { Button } from '../components/Button'
import { ProductCard } from '../components/ProductCard'
import { PaymentBadges } from '../components/PaymentBadges'
import { PageState } from '../components/PageState'
import { Seo } from '../components/Seo'
import { ReviewForm, Stars } from '../components/ReviewForm'
import { ReviewList } from '../components/ReviewList'
import { useAuth } from '../contexts/AuthContext'
import { Price } from '../components/Price'
import { metaPixel } from '../lib/metaPixel'
import { ga4 } from '../lib/ga4'
import { i18n } from '@lingui/core'

const productLayout = 'max-w-7xl mx-auto px-4 py-8 [overflow-wrap:anywhere]'
const productGrid = 'grid grid-cols-1 md:grid-cols-2 gap-8'
const gallery = 'aspect-square max-h-[60vh] md:max-h-none bg-surface rounded-md overflow-hidden mb-3'

type ReviewRequest = { productId: number; userId?: number; submitted?: Review }

function withReview(reviews: Review[], submitted: Review) {
  return { reviews: [submitted, ...reviews.filter(r => r.id !== submitted.id)].slice(0, 20), hasReviewed: true }
}

export function ProductPage() {
  useLingui()
  const { slug } = useParams()
  const { locale } = useLocale()
  const { addItem } = useCart()
  const [product, setProduct] = useState<Product | null>(null)
  const [variants, setVariants] = useState<Variant[]>([])
  const [selectedVariant, setSelectedVariant] = useState<Variant | null>(null)
  const [selectedImage, setSelectedImage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [justAdded, setJustAdded] = useState(false)
  const [quantity, setQuantity] = useState(1)
  const [relatedProducts, setRelatedProducts] = useState<Product[]>([])
  const [reviewResult, setReviewResult] = useState<{
    productId: number
    userId?: number
    reviews: Review[] | null
    hasReviewed: boolean
    retrying?: boolean
  }>()
  const [reviewsKey, setReviewsKey] = useState(0)
  const reviewSection = useRef<HTMLDivElement>(null)
  const pendingReviews = useRef<ReviewRequest | null>(null)
  const { user } = useAuth()
  const addedTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const handleAddToCart = () => {
    const p = product
    if (!p) return
    // Never offer more than the selected size has in stock — checkout is
    // authoritative, but the PDP should not even try.
    const qty = maxQuantity != null ? Math.min(quantity, maxQuantity) : quantity
    addItem(p, selectedVariant || undefined, qty)
    setJustAdded(true)
    clearTimeout(addedTimer.current)
    addedTimer.current = setTimeout(() => setJustAdded(false), 1500)
  }

  useEffect(() => {
    return () => clearTimeout(addedTimer.current)
  }, [])

  useEffect(() => {
    if (!slug) return
    const ac = new AbortController()
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true)
    setError(null)
    setSelectedVariant(null)
    setSelectedImage(0)
    let pending = 2
    const done = () => { if (--pending === 0) setLoading(false) }
    getProduct(slug, ac.signal).then((p) => { setProduct(p); done() }).catch((e) => {
      if (e?.name === 'AbortError') return
      console.error('Product fetch failed', e)
      setError(i18n.t('Failed to load product'))
      done()
    })
    getProductVariants(slug, ac.signal).then((v) => {
      setVariants(v)
      // Sync with stock: pre-select the first size that can actually ship.
      if (v.length > 0) setSelectedVariant(v.find((x) => x.stock > 0) ?? v[0])
      done()
    }).catch((e) => {
      if (e?.name === 'AbortError') return
      console.error('Variants fetch failed', e)
      done()
    })
    return () => ac.abort()
  }, [slug])

  useEffect(() => {
    if (!product) return
    const name = locale === 'ar' ? product.name_ar : product.name_en
    const price = selectedVariant?.price ?? product.price ?? 0
    metaPixel.viewContent(name, product.sku, price)
    ga4.viewItem({
      item_id: String(product.id),
      item_name: name,
      price,
      ...(selectedVariant?.name_en ? { item_variant: selectedVariant.name_en } : {}),
    })
  }, [product, selectedVariant, locale])

  const productId = product?.id
  const userId = user?.id
  useEffect(() => {
    if (!productId) return
    const ac = new AbortController()
    const request: ReviewRequest = { productId, userId }
    pendingReviews.current = request
    getReviews(productId, ac.signal)
      .then(data => {
        if (ac.signal.aborted) return
        const section = reviewSection.current
        if (section?.contains(document.activeElement)) section.focus({ preventScroll: true })
        // Back can start a list request before an earlier submission commits.
        const result = request.submitted ? withReview(data.reviews, request.submitted) : data
        setReviewResult({ productId, userId, ...result })
      })
      .catch(() => {
        if (ac.signal.aborted) return
        const { submitted } = request
        setReviewResult({ productId, userId, reviews: submitted ? [submitted] : null, hasReviewed: !!submitted })
      })
      .finally(() => { if (pendingReviews.current === request) pendingReviews.current = null })
    return () => { ac.abort(); pendingReviews.current = null }
  }, [productId, userId, reviewsKey])

  const current = reviewResult && reviewResult.productId === productId && reviewResult.userId === userId ? reviewResult : undefined
  const reviews = current?.reviews ?? []
  function addReview(review: Review) {
    const pending = pendingReviews.current
    const returning = pending?.productId === review.product_id && pending.userId === review.user_id
    if (returning) pending.submitted = review
    setReviewResult(previous => {
      if (previous?.productId === review.product_id && previous.userId === review.user_id) {
        return { ...previous, ...withReview(previous.reviews ?? [], review) }
      }
      if (!returning) return previous
      return { productId: review.product_id, userId: review.user_id, reviews: [review], hasReviewed: true }
    })
  }
  const avgRating = reviews.length > 0
    ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length
    : 0

  useEffect(() => {
    if (!product?.category_id) return
    const ac = new AbortController()
    getProducts({ category: String(product.category_id), limit: '5' }, ac.signal)
      .then((list) => setRelatedProducts((list ?? []).filter((p) => p.id !== product.id).slice(0, 4)))
      .catch((e) => { if (e?.name !== 'AbortError') console.error('Related products fetch failed', e) })
    return () => ac.abort()
  }, [product?.id, product?.category_id])

  if (loading) {
    // Until the product arrives, the thumbnail count and title height are unknown.
    const pending = product?.slug === slug ? product : null
    const photos = getProductImages(pending?.images ?? null)
    return (
      <div className={`${productLayout} min-h-screen`} role="status" aria-label={i18n.t('Loading...')}>
        <div className={productGrid} aria-hidden="true">
          <div>
            <div className={`${gallery} grid place-items-center text-ink-muted`}>{i18n.t('Loading...')}</div>
            {photos.length > 1 && <div className="flex flex-wrap gap-2">
              {photos.map((_, i) => <div key={i} className="w-16 h-16 rounded bg-surface" />)}
            </div>}
          </div>
          {pending && <div>
            {pending.origin && <div className="h-6 w-20 bg-surface rounded-full mb-2" />}
            <div className="text-3xl font-medium font-display mb-2 break-words">{locale === 'ar' ? pending.name_ar : pending.name_en}</div>
            <div className="h-8 w-1/3 bg-surface rounded mb-4" />
          </div>}
        </div>
      </div>
    )
  }
  if (error) return <PageState error={error} />
  if (!product) return <PageState empty emptyMessage={i18n.t('Product not found')} />

  const displayPrice = selectedVariant?.price ?? product.price
  // Size-availability sync: for variant products, quantity is capped at the
  // selected size's stock; for plain products it isn't (product-level).
  const maxQuantity = selectedVariant?.stock ?? null
  const images = getProductImages(product.images)
  const firstImage = images[0]
  const photo = images[selectedImage]
  const webp = photo?.replace(/\.\w+$/, '.webp')
  const siteUrl = import.meta.env.VITE_SITE_URL || 'https://albaharperfumes.com'
  const productImageUrl = firstImage ? `${siteUrl}${firstImage}` : undefined

  const seoTitle = (locale === 'ar' ? (product.meta_title_ar || product.name_ar) : (product.meta_title_en || product.name_en))
  const seoDescription = (locale === 'ar'
    ? (product.meta_description_ar || product.description_ar)
    : (product.meta_description_en || product.description_en))?.slice(0, 160)

  return (
    <div className={productLayout}>
      <Seo
        title={seoTitle}
        description={seoDescription}
        image={productImageUrl}
        jsonLd={{
          "@context": "https://schema.org",
          "@type": "Product",
          "name": locale === 'ar' ? product.name_ar : product.name_en,
          "description": (locale === 'ar' ? product.description_ar : product.description_en)?.slice(0, 300),
          "image": productImageUrl,
          "brand": { "@type": "Brand", "name": "Al Bahar Perfumes" },
          "offers": {
            "@type": "Offer",
            "price": displayPrice.toFixed(3),
            "priceCurrency": "KWD",
            "availability": product.in_stock
              ? "https://schema.org/InStock"
              : "https://schema.org/OutOfStock",
            "url": `${siteUrl}/products/${product.slug}`,
          },
        }}
      />
      <div className={productGrid}>
        <div>
          <div className={gallery}>
            {photo ? (
              <div className="relative w-full h-full">
                <picture>
                  <source srcSet={`${webp}?w=1600`} media="(min-width: 768px)" type="image/webp" width="1600" height="1600" />
                  <source srcSet={`${webp}?w=800`} type="image/webp" width="800" height="800" />
                  <img src={photo} alt={locale === 'ar' ? product.name_ar : product.name_en}
                    className="w-full h-full object-cover" width="800" height="800" fetchPriority="high"
                    onError={e => { e.currentTarget.style.display = 'none' }}
                    onLoad={e => { e.currentTarget.style.display = '' }} />
                </picture>
                {!product.in_stock && (
                  <div className="absolute inset-0 flex items-center justify-center" dir="ltr">
                    <span className="bg-black/60 text-white text-[10px] font-bold tracking-[0.15em] px-3 py-1 rounded-full select-none uppercase">
                      {i18n.t('Sold Out')}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="w-full h-full bg-surface flex items-center justify-center p-6">
                <div className="text-center">
                  <div className="text-6xl mb-3 opacity-20">ع</div>
                  <p className="text-sm text-ink-muted/70 leading-tight line-clamp-4">{locale === 'ar' ? product.name_ar : product.name_en}</p>
                </div>
              </div>
            )}
          </div>
          {images.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {images.map((img, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={i18n.t('Product photo {number}', { number: i + 1 })}
                  aria-pressed={i === selectedImage}
                  onClick={() => setSelectedImage(i)}
                  className={`w-16 h-16 rounded overflow-hidden border-2 ${i === selectedImage ? 'border-primary' : 'border-transparent'}`}
                >
                  <picture>
                    <source srcSet={`/imgs/${img.replace('/imgs/', '').replace(/\.\w+$/, '')}.webp?w=128`} type="image/webp" width="64" height="64" />
                    <img src={img} alt="" className="w-full h-full object-cover" width="64" height="64" loading="lazy" />
                  </picture>
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          {product.origin && (
            <div className="flex items-center gap-1 text-xs text-ink-muted bg-surface rounded-full px-3 py-1 mb-2 w-fit rtl:flex-row-reverse max-w-[200px]">
              <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
              <span className="truncate" title={product.origin}>{product.origin}</span>
            </div>
          )}
            <h1 className="text-3xl font-medium font-display mb-2 break-words">{locale === 'ar' ? product.name_ar : product.name_en}</h1>
          <p className="text-2xl text-primary font-bold mb-4">
            <Price item={selectedVariant ?? product} />
          </p>
          <div className="flex items-center gap-2 min-h-5 mb-3">
            {avgRating > 0 && <>
              <Stars rating={Math.round(avgRating)} size="sm" />
              <span className="text-sm text-ink-dim">({reviews.length})</span>
            </>}
          </div>
          {product.concentration && (
            <p className="text-sm text-ink-muted mb-1">
              {i18n.t('Concentration')}: {product.concentration}
            </p>
          )}
          {product.volume && variants.length === 0 && (
            <p className="text-sm text-ink-muted mb-4">
              {i18n.t('Volume')}: {product.volume}
            </p>
          )}
          {variants.length > 0 && (
            <div className="mb-6">
              <h3 className="text-sm font-semibold mb-2">{i18n.t('Size / Quantity')}</h3>
              <div className="flex flex-wrap gap-2">
                {variants.map((v) => {
                  const soldOut = v.stock <= 0
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={soldOut}
                      aria-pressed={selectedVariant?.id === v.id}
                      onClick={() => {
                        setSelectedVariant(v)
                        // Switching sizes pulls quantity down to the new size's stock.
                        setQuantity((q) => Math.min(q, Math.max(v.stock, 1)))
                      }}
                      className={`px-4 py-2 rounded-lg border text-sm transition-colors ${
                        selectedVariant?.id === v.id
                          ? 'border-primary bg-primary-dim/20 text-primary font-semibold'
                          : 'border-border hover:border-primary'
                      } ${soldOut ? 'opacity-40 cursor-not-allowed line-through' : ''}`}
                    >
                      {locale === 'ar' ? v.name_ar : v.name_en} <Price item={v} />{soldOut ? ` · ${i18n.t('Sold out')}` : ''}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          <div className="mb-6">
            <details className="md:block" open>
              <summary className="md:hidden text-sm font-semibold text-primary-text cursor-pointer py-1 select-none">{i18n.t('Description')}</summary>
              <div className="text-ink leading-relaxed whitespace-pre-line break-words mt-2">{locale === 'ar' ? product.description_ar : product.description_en}</div>
            </details>
          </div>
          <div className="hidden md:flex flex-wrap items-center gap-3 mb-6">
            <div className={`flex items-center border border-border rounded-lg overflow-hidden ${!product.in_stock ? 'opacity-40' : ''}`}>
              <button
                type="button"
                onClick={() => setQuantity(Math.max(1, quantity - 1))}
                className="px-3 py-2 text-lg hover:bg-surface transition-colors"
                disabled={!product.in_stock}
                aria-label={i18n.t('Decrease quantity')}
              >−</button>
              <span className="px-4 py-2 min-w-[40px] text-center font-medium">{!product.in_stock ? 0 : quantity}</span>
              <button
                type="button"
                onClick={() => setQuantity(q => q + 1)}
                className="px-3 py-2 text-lg hover:bg-surface transition-colors"
                disabled={!product.in_stock || (maxQuantity != null && quantity >= maxQuantity)}
                aria-label={i18n.t('Increase quantity')}
              >+</button>
            </div>
            {maxQuantity != null && maxQuantity > 0 && quantity >= maxQuantity && (
              <p className="text-xs text-ink-dim">{i18n.t('Only {qty} left in this size', { qty: maxQuantity })}</p>
            )}
            {!product.in_stock ? (
              <Button type="button" disabled>
                {i18n.t('Out of Stock')}
              </Button>
            ) : (
            <Button
              type="button"
              onClick={handleAddToCart}
              className={justAdded ? '!bg-success !text-white border-success animate-cart-bounce' : ''}
            >
              {justAdded ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-lg leading-none">✓</span>
                  <span>{i18n.t('Added!')}</span>
                </span>
              ) : (
                i18n.t('Add to Cart')
              )}
            </Button>
            )}
          </div>

          <div className={`md:hidden fixed bottom-0 left-0 right-0 z-40 bg-surface border-t border-border px-4 py-3 flex flex-wrap items-center gap-3 ${!product.in_stock ? 'opacity-40 pointer-events-none' : ''}`}>
            <p className="text-primary-text font-bold text-lg max-w-full min-w-[80px]"><Price item={selectedVariant ?? product} /></p>
            <div className="flex items-center border border-border rounded-lg overflow-hidden">
              <button type="button" onClick={() => setQuantity(Math.max(1, quantity - 1))} className="w-9 h-9 inline-flex items-center justify-center text-sm hover:bg-surface transition-colors" aria-label={i18n.t('Decrease quantity')}>−</button>
              <span className="px-1 min-w-[32px] text-center font-medium text-sm">{quantity}</span>
              <button type="button" onClick={() => setQuantity(q => q + 1)} className="w-9 h-9 inline-flex items-center justify-center text-sm hover:bg-surface transition-colors" disabled={maxQuantity != null && quantity >= maxQuantity} aria-label={i18n.t('Increase quantity')}>+</button>
            </div>
            <Button type="button" onClick={handleAddToCart} className={`flex-1 ${justAdded ? '!bg-success !text-white border-success animate-cart-bounce' : ''}`}>
              {justAdded ? i18n.t('Added!') : i18n.t('Add to Cart')}
            </Button>
          </div>
          <div className="md:hidden h-16" />
          {justAdded && (
            <p className="text-sm text-success mb-4 animate-fade-in">
              {i18n.t('Added to cart')}
            </p>
          )}
          <div className="flex items-center gap-4 mb-6">
            <button
              type="button"
              onClick={() => {
                if (navigator.share) {
                  navigator.share({ title: locale === 'ar' ? product.name_ar : product.name_en, url: window.location.href })
                } else {
                  navigator.clipboard.writeText(window.location.href)
                  alert(i18n.t('Link copied!'))
                }
              }}
              className="text-sm text-ink-muted hover:text-primary transition-colors inline-flex items-center gap-1.5"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
              {i18n.t('Share')}
            </button>
          </div>
          <div className="border-t border-border pt-6 space-y-4">
            <div>
              <p className="text-xs text-ink-muted mb-2 font-medium">{i18n.t('Accepted Payments')}</p>
              <PaymentBadges />
            </div>
            <div>
              <picture>
                <source srcSet="/imgs/trust-badges.webp" type="image/webp" />
                <img
                  src="/imgs/trust-badges.png"
                  alt={i18n.t('Trust badges')}
                  className="w-[400px] max-w-full h-auto"
                  loading="lazy"
                  width="1611"
                  height="724"
                />
              </picture>
            </div>
          </div>
        </div>
      </div>
      <div className="mt-12 sm:mt-16 border-t border-border pt-8 sm:pt-12">
        <h2 className="text-xl sm:text-2xl font-semibold font-display mb-6">{i18n.t('Customer Reviews')}</h2>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-6 lg:gap-8">
          <div className="order-1 lg:order-1">
            {(!user || current?.reviews) && <ReviewForm
              key={`${product.id}:${userId}`}
              productId={product.id}
              productName={locale === 'ar' ? product.name_ar : product.name_en}
              onReviewSubmitted={addReview}
              hasReviewed={!!current?.hasReviewed || reviews.some(r => r.user_id === userId)}
            />}
            {avgRating > 0 && (
              <div className="bg-surface rounded-lg p-4 sm:p-6 mt-4 text-center">
                <p className="text-3xl font-bold text-primary">{avgRating.toFixed(1)}</p>
                <Stars rating={Math.round(avgRating)} size="sm" />
                <p className="text-sm text-ink-dim mt-1">{i18n.t('{count} reviews', { count: reviews.length })}</p>
              </div>
            )}
          </div>
          <div ref={reviewSection} tabIndex={-1} className="order-2">
            <ReviewList reviews={current?.reviews} retrying={current?.retrying} onRetry={() => {
              if (!current || current.retrying) return
              setReviewResult({ ...current, retrying: true })
              setReviewsKey(k => k + 1)
            }} />
          </div>
        </div>
      </div>
      {relatedProducts.length > 0 && (
        <div className="mt-16">
          <h2 className="text-2xl font-semibold font-display mb-6">{i18n.t('You May Also Like')}</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {relatedProducts.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
