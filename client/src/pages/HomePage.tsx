import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getFeaturedProducts, getProducts } from '../lib/api'
import type { Product } from '../lib/types'
import { ProductSection } from '../components/ProductSection'
import { WhyChooseUs } from '../components/WhyChooseUs'
import { FAQ } from '../components/FAQ'
import { ServicesSection } from '../components/ServicesSection'
import { CustomerReviews } from '../components/CustomerReviews'
import { InstagramFeed } from '../components/InstagramFeed'
import { FadeInSection } from '../components/FadeInSection'
import { Seo } from '../components/Seo'
import { Banner } from '../components/Banner'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

export function HomePage() {
  useLingui()
  const [featured, setFeatured] = useState<Product[]>([])
  const [bakhoorProducts, setBakhoorProducts] = useState<Product[]>([])
  const [muskProducts, setMuskProducts] = useState<Product[]>([])
  const [perfumeProducts, setPerfumeProducts] = useState<Product[]>([])

  useEffect(() => {
    const ac = new AbortController()
    Promise.all([
      getFeaturedProducts(ac.signal).then(setFeatured),
      getProducts({ category_slug: 'bakhoor' }, ac.signal).then(setBakhoorProducts),
      getProducts({ category_slug: 'musk-oils' }, ac.signal).then(setMuskProducts),
      getProducts({ category_slug: 'perfumes' }, ac.signal).then(setPerfumeProducts),
    ]).catch((e) => {
      if (e?.name === 'AbortError') return
      console.error('Home fetch failed', e)
    })
    return () => ac.abort()
  }, [])

  return (
    <div>
        <Seo title={i18n.t('Home')} description={i18n.t('Premium oud, bakhoor, and perfume oils in Kuwait')} image={`${import.meta.env.VITE_SITE_URL || 'https://albaharperfumes.com'}/imgs/hero-main.webp`} />
      <section className="relative">
        <div className="absolute inset-0 bg-gradient-to-t from-black/30 to-transparent z-10 pointer-events-none" />
        <picture>
          <source srcSet="/imgs/hero-main.webp" type="image/webp" />
          <img
            src="/imgs/hero-main.png"
            alt={ALBAHAR_BRAND}
            className="w-full h-[500px] md:h-[750px] object-cover"
            loading="eager"
          />
        </picture>
        <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
          <div className="text-center text-white">
            <h1 className="text-4xl md:text-5xl font-display font-normal tracking-tight mb-4 animate-fade-in-up">{ALBAHAR_BRAND}</h1>
            <p className="text-lg mb-8 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>{i18n.t('Luxury in Every Drop')}</p>
            <Link
              to="/products"
              className="bg-primary text-white px-8 py-3 rounded-md hover:bg-primary-hover transition-all duration-200 ease-out inline-block animate-fade-in-up"
              style={{ animationDelay: '0.2s' }}
            >
              {i18n.t('Shop Now')}
            </Link>
          </div>
        </div>
      </section>

      <FadeInSection><ProductSection
        title={i18n.t('Natural Oud Oils')}
        products={featured}
        linkTo="/products?category_slug=oud-oils"
      /></FadeInSection>

      <FadeInSection><Banner src="/imgs/hero-banner.png" alt={i18n.t('{brand} banner', { brand: ALBAHAR_BRAND })} /></FadeInSection>

      <FadeInSection><ProductSection
        title={i18n.t('Bakhoor')}
        products={bakhoorProducts}
        linkTo="/products?category_slug=bakhoor"
      /></FadeInSection>

      <FadeInSection><Banner src="/imgs/banner-bakhoor.png" alt={i18n.t('Bakhoor products banner')} /></FadeInSection>

      <FadeInSection><ProductSection
        title={i18n.t('Musk Oils')}
        products={muskProducts}
        linkTo="/products?category_slug=musk-oils"
      /></FadeInSection>

      <FadeInSection><ProductSection
        title={i18n.t('Perfumes')}
        products={perfumeProducts}
        linkTo="/products?category_slug=perfumes"
      /></FadeInSection>

      <FadeInSection><ServicesSection /></FadeInSection>
      <FadeInSection><WhyChooseUs /></FadeInSection>
      <InstagramFeed />
      <FadeInSection><CustomerReviews /></FadeInSection>
      <FadeInSection><FAQ /></FadeInSection>
    </div>
  )
}
