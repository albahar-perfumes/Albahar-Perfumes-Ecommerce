import { useEffect, useState, useRef } from 'react'
import { Link } from 'react-router-dom'
import { getFeaturedProducts, getCategories } from '../lib/api'
import type { Product, Category } from '../lib/types'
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
import { useTheme } from '../contexts/ThemeContext'
import { useLocale } from '../contexts/LocaleContext'
import { i18n } from '@lingui/core'

export function HomePage() {
  useLingui()
  const { locale } = useLocale()
  const { isDark } = useTheme()
  const [categories, setCategories] = useState<Category[]>([])
  const [allFeatured, setAllFeatured] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  function loadProducts() {
    const ac = new AbortController()
    abortRef.current = ac
    const currentAc = ac
    Promise.allSettled([
      getCategories(ac.signal).then(setCategories),
      getFeaturedProducts(ac.signal).then(setAllFeatured),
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

  function featuredByCategory(slug: string): Product[] {
    const cat = categories.find((c) => c.slug === slug)
    if (!cat) return []
    return allFeatured.filter((p) => p.category_id === cat.id)
  }

  const heroBase = `${locale === 'ar' ? 'hero-ar' : 'hero-en'}-${isDark ? 'dark' : 'light'}`

  return (
    <div>
        <Seo title={i18n.t('Home')} description={i18n.t('Premium oud, bakhoor, and perfume oils in Kuwait')} image={`${import.meta.env.VITE_SITE_URL || 'https://albaharperfumes.com'}/imgs/${heroBase}.webp`} />
      <section className="relative hero-grain overflow-hidden">
        <div className="grid md:grid-cols-2">
          <div className="order-2 md:order-1 flex items-center bg-[#2D1F14] text-white px-7 py-14 md:px-14 md:py-20 md:min-h-[80vh]">
            <div className="max-w-xl w-full">
              <p className="animate-hero-reveal font-body text-[var(--color-accent)] text-sm md:text-base font-semibold tracking-[0.08em] uppercase mb-5">{i18n.t('Luxury in Every Drop')}</p>
              <h1 className="animate-hero-reveal [animation-delay:0.12s] font-display text-[clamp(2.75rem,6vw,5.5rem)] font-black tracking-[-0.04em] leading-[0.95] mb-6">{ALBAHAR_BRAND}</h1>
              <p className="animate-hero-reveal [animation-delay:0.24s] font-body text-white/75 text-base md:text-lg leading-relaxed mb-9 max-w-md">{i18n.t('Authentic oud, bakhoor and perfume oils, crafted in Kuwait')}</p>
              <div className="animate-hero-reveal [animation-delay:0.36s] flex flex-wrap gap-3">
                <Link to="/products" className="bg-[var(--color-accent)] text-[#1C1A18] px-7 py-3 rounded-md hover:brightness-110 active:scale-[0.98] transition-transform duration-200 ease-out inline-block text-sm md:text-base font-semibold">{i18n.t('Shop Now')}</Link>
                <Link to="/products?category_slug=oud-oils" className="border border-white/40 text-white px-7 py-3 rounded-md hover:bg-white/10 active:scale-[0.98] transition-all duration-200 ease-out inline-block text-sm md:text-base">{i18n.t('Explore Collections')}</Link>
              </div>
            </div>
          </div>
          <div className="order-1 md:order-2 relative min-h-[50vh] md:min-h-[80vh] overflow-hidden">
            <picture>
              <source srcSet={`/imgs/${heroBase}-phone.webp`} media="(max-width: 767px)" type="image/webp" width="800" height="1000" />
              <source srcSet={`/imgs/${heroBase}.webp`} type="image/webp" />
              <img
                src={`/imgs/${heroBase}.jpg`}
                alt={locale === 'ar' ? 'مجموعة العود والعطور الفاخرة من البحر للعطور' : 'Al Bahar Perfumes luxury oud and perfume collection'}
                className="absolute inset-0 w-full h-full object-cover animate-hero-zoom will-change-transform"
                loading="eager"
                fetchPriority="high"
                width="1920"
                height="750"
              />
            </picture>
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
        title={i18n.t('Perfumes')}
        products={featuredByCategory('perfumes')}
        linkTo="/products?category_slug=perfumes"
        loading={loading}
      />

      <ProductSection
        title={i18n.t('Natural Oud Oils')}
        products={featuredByCategory('oud-oils')}
        linkTo="/products?category_slug=oud-oils"
        loading={loading}
      />

      <Banner src="/imgs/hero-banner.png" alt={i18n.t('{brand} banner', { brand: ALBAHAR_BRAND })} to="/products?category_slug=incense" />

      <ProductSection
        title={i18n.t('Incense')}
        products={featuredByCategory('incense')}
        linkTo="/products?category_slug=incense"
        loading={loading}
      />

      <ProductSection
        title={i18n.t('Musk Oils')}
        products={featuredByCategory('musk-oils')}
        linkTo="/products?category_slug=musk-oils"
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
