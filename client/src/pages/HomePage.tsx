import { useEffect, useState, useRef } from 'react'
import { Link } from 'react-router-dom'
import { getFeaturedProducts, getProducts } from '../lib/api'
import type { Product } from '../lib/types'
import { ProductSection } from '../components/ProductSection'
import { WhyChooseUs } from '../components/WhyChooseUs'
import { FAQ } from '../components/FAQ'
import { ServicesSection } from '../components/ServicesSection'
import { CustomerReviews } from '../components/CustomerReviews'
import { InstagramFeed } from '../components/InstagramFeed'
import { Seo } from '../components/Seo'
import { Banner } from '../components/Banner'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

export function HomePage() {
  useLingui()
  const [featured, setFeatured] = useState<Product[]>([])
  const [oudProducts, setOudProducts] = useState<Product[]>([])
  const [bakhoorProducts, setBakhoorProducts] = useState<Product[]>([])
  const [muskProducts, setMuskProducts] = useState<Product[]>([])
  const [perfumeProducts, setPerfumeProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  function loadProducts() {
    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac
    setLoading(true)
    setFetchError(false)
    const currentAc = ac
    Promise.allSettled([
      getFeaturedProducts(ac.signal).then(setFeatured),
      getProducts({ category_slug: 'oud-oils' }, ac.signal).then((r: any) => setOudProducts(r.data || r)),
      getProducts({ category_slug: 'bakhoor' }, ac.signal).then((r: any) => setBakhoorProducts(r.data || r)),
      getProducts({ category_slug: 'musk-oils' }, ac.signal).then((r: any) => setMuskProducts(r.data || r)),
      getProducts({ category_slug: 'perfumes' }, ac.signal).then((r: any) => setPerfumeProducts(r.data || r)),
    ]).then((results) => {
      if (currentAc !== abortRef.current) return
      const failedCount = results.filter((r) => r.status === 'rejected').length
      if (failedCount === results.length) setFetchError(true)
    }).catch((e) => {
      if (currentAc !== abortRef.current) return
      console.error('Home fetch failed', e)
      setFetchError(true)
    }).finally(() => setLoading(false))
    return () => ac.abort()
  }

  useEffect(() => {
    loadProducts()
    return () => abortRef.current?.abort()
  }, [])

  return (
    <div>
        <Seo title={i18n.t('Home')} description={i18n.t('Premium oud, bakhoor, and perfume oils in Kuwait')} image={`${import.meta.env.VITE_SITE_URL || 'https://albaharperfumes.com'}/imgs/hero-main-new.webp`} />
      <section className="relative overflow-hidden hero-grain">
        <picture>
          <source srcSet="/imgs/hero-mobile-800x1000.webp 800w" media="(max-width: 767px)" type="image/webp" width="800" height="1000" />
          <source srcSet="/imgs/hero-main-new.webp" type="image/webp" />
          <img
            src="/imgs/hero-main-new.jpg"
            alt=""
            className="w-full aspect-[4/5] md:h-auto md:aspect-[1920/750] object-cover animate-hero-zoom will-change-transform"
            loading="eager"
            fetchPriority="high"
            width="1920"
            height="750"
          />
        </picture>
        <div className="absolute inset-0 ltr:bg-gradient-to-r rtl:bg-gradient-to-l from-black/70 via-black/40 to-transparent flex items-center justify-center md:justify-start px-6 md:px-16">
          <div className="text-center text-white max-w-2xl">
            <h1 className="font-display text-[clamp(2.5rem,8vw,7rem)] font-black tracking-[-0.04em] leading-[0.9] mb-4 md:mb-6">{ALBAHAR_BRAND}</h1>
            <p className="font-body text-sm md:text-lg font-medium text-white/85 tracking-[0.06em] uppercase mb-6 md:mb-10">{i18n.t('Luxury in Every Drop')}</p>
            <Link
              to="/products"
              className="bg-primary text-white px-6 py-2 md:px-8 md:py-3 rounded-md hover:bg-primary-hover active:scale-[0.98] transition-colors transition-transform duration-200 ease-out inline-block text-sm md:text-base"
            >
              {i18n.t('Shop Now')}
            </Link>
          </div>
        </div>
      </section>

      {fetchError && (
        <div className="max-w-7xl mx-auto px-4 pt-8 text-center">
          <p className="text-ink-dim mb-3">{i18n.t('Failed to load products')}</p>
          <button onClick={() => loadProducts()} className="text-primary hover:underline text-sm">{i18n.t('Retry')}</button>
        </div>
      )}

      <ProductSection
        title={i18n.t('Featured Products')}
        products={featured}
        linkTo="/products"
        loading={loading}
      />

      <ProductSection
        title={i18n.t('Natural Oud Oils')}
        products={oudProducts}
        linkTo="/products?category_slug=oud-oils"
        loading={loading}
      />

      <Banner src="/imgs/hero-banner.png" alt={i18n.t('{brand} banner', { brand: ALBAHAR_BRAND })} to="/products?category_slug=bakhoor" />

      <ProductSection
        title={i18n.t('Bakhoor')}
        products={bakhoorProducts}
        linkTo="/products?category_slug=bakhoor"
        loading={loading}
      />

      <ProductSection
        title={i18n.t('Musk Oils')}
        products={muskProducts}
        linkTo="/products?category_slug=musk-oils"
        loading={loading}
      />

      <ProductSection
        title={i18n.t('Perfumes')}
        products={perfumeProducts}
        linkTo="/products?category_slug=perfumes"
        loading={loading}
      />

      <ServicesSection />
      <WhyChooseUs />
      <InstagramFeed />
      <CustomerReviews />
      <FAQ />
    </div>
  )
}
