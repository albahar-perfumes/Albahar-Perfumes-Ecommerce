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
      <section className="relative overflow-hidden hero-grain">
        <picture>
          <source srcSet={`/imgs/${heroBase}-phone.webp`} media="(max-width: 767px)" type="image/webp" width="800" height="1000" />
          <source srcSet={`/imgs/${heroBase}.webp`} type="image/webp" />
          <img
            src={`/imgs/${heroBase}.jpg`}
            alt={locale === 'ar' ? 'مجموعة العود والعطور الفاخرة من البحر للعطور' : 'Al Bahar Perfumes luxury oud and perfume collection'}
            className="w-full aspect-[4/5] max-h-[70vh] md:max-h-none md:h-auto md:aspect-[1920/750] object-cover animate-hero-zoom will-change-transform"
            loading="eager"
            fetchPriority="high"
            width="1920"
            height="750"
          />
        </picture>
        <div className="absolute inset-0 z-[1] bg-gradient-to-r rtl:bg-gradient-to-l from-black/30 via-black/10 to-transparent flex items-center justify-center ltr:md:justify-start rtl:md:justify-end px-6 md:px-16">
          <div className="text-center text-white max-w-2xl [text-shadow:0_2px_12px_rgba(0,0,0,0.45)]">
            <h1 className="animate-hero-reveal font-display text-[clamp(2.5rem,8vw,7rem)] font-black tracking-[-0.04em] leading-[0.9] mb-4 md:mb-6">{ALBAHAR_BRAND}</h1>
            <p className="animate-hero-reveal [animation-delay:0.12s] font-body text-white/80 text-sm md:text-lg leading-relaxed mb-6 md:mb-10 max-w-xl mx-auto">{i18n.t('Authentic oud, bakhoor and perfume oils, crafted in Kuwait')}</p>
            <div className="animate-hero-reveal [animation-delay:0.24s]">
              <Link
                to="/products?category_slug=perfumes"
                className="bg-[var(--color-primary-button)] text-white px-6 py-2 md:px-8 md:py-3 rounded-md hover:brightness-110 active:scale-[0.98] transition-transform duration-200 ease-out inline-block text-sm md:text-base"
              >
                {i18n.t('Shop Now')}
              </Link>
            </div>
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

      <Banner
        src="/imgs/hero-banner.png"
        alt={i18n.t('{brand} banner', { brand: ALBAHAR_BRAND })}
        to="/products?category_slug=incense"
        priority
        webpSrcSet="/imgs/hero-banner-480w.webp 480w, /imgs/hero-banner-800w.webp 800w, /imgs/hero-banner-1200w.webp 1200w, /imgs/hero-banner-1600w.webp 1600w, /imgs/hero-banner.webp 3366w"
        sizes="100vw"
      />

      <ProductSection
        title={i18n.t('Incense')}
        products={featuredByCategory('incense')}
        linkTo="/products?category_slug=incense"
        loading={loading}
      />

      <ProductSection
        title={i18n.t('Perfume Oils')}
        products={featuredByCategory('perfume-oils')}
        linkTo="/products?category_slug=perfume-oils"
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
