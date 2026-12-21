import { useEffect, useLayoutEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useLocale } from '../contexts/LocaleContext'
import { getHomeHero, type HomeHero } from '../lib/api/homepage'
import type { HomeOpening } from '../../../server/lib/homepage'
import { HomeHeroView } from '../components/HomeHeroView'
import { HomeDepartments } from '../components/HomeDepartments'
import { HomeCollection, HomeDiscovery } from '../components/HomeCollection'
import { HomeOils } from '../components/HomeOils'
import { getFeaturedProducts, getProducts } from '../lib/api/products'
import type { Product } from '../lib/types'
import { Seo } from '../components/Seo'
import { ServicesSection } from '../components/ServicesSection'
import { WhyChooseUs } from '../components/WhyChooseUs'
import { InstagramFeed } from '../components/InstagramFeed'
import { CustomerReviews } from '../components/CustomerReviews'
import { FAQ } from '../components/FAQ'
import './home.css'

function selectFeatured(featured: Product[]) {
  // Prefer the photographed selection when staff have featured these products.
  const order = ['MUSK-POMEGRANATE', 'PERF-SIGNATURE', 'OUD-PRACHIN', 'MUSK-PEACH']
  const rank = (product: Product) => order.includes(product.sku) ? order.indexOf(product.sku) : order.length
  return featured.slice().sort((a, b) => rank(a) - rank(b)).slice(0, 4)
}

function Catalogue() {
  const { i18n } = useLingui()
  const { hash } = useLocation()
  const [featured, setFeatured] = useState<Product[]>()
  const [gift, setGift] = useState<Product>()
  const [perfumes, setPerfumes] = useState<Product[]>([])
  const [oils, setOils] = useState<Product[][]>([])
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const ac = new AbortController()
    const { signal } = ac
    const failed = () => { if (!signal.aborted) setFailed(true) }
    getFeaturedProducts(signal).then(data => {
      if (!signal.aborted) setFeatured(selectFeatured(data))
    }).catch(failed)
    getProducts({ sku: 'PERF-DISCOVERY', limit: '1' }, signal).then(data => {
      if (!signal.aborted) setGift(data.find(p => p.sku === 'PERF-DISCOVERY'))
    }).catch(failed)
    getProducts({ category_slug: 'perfumes', limit: '100' }, signal).then(data => {
      if (!signal.aborted) setPerfumes(data)
    }).catch(failed)
    Promise.all(['oud-oils', 'musk-oils', 'flower-oils'].map(category_slug =>
      getProducts({ category_slug, limit: '100' }, signal)
    )).then(groups => {
      if (!signal.aborted) setOils(groups)
    }).catch(failed)
    return () => ac.abort()
  }, [revision])

  // The router looks up fragment targets before their catalogue rows exist.
  const ready = !!featured && oils.length > 0 && (hash !== '#discovery' || !!gift)
  useLayoutEffect(() => {
    if (!ready || (hash !== '#compare' && hash !== '#discovery')) return
    const target = document.getElementById(hash.slice(1))
    if (!target) return
    target.focus({ preventScroll: true })
    window.scrollTo({ top: window.scrollY + target.getBoundingClientRect().top, behavior: 'instant' })
  }, [hash, ready])

  return <>
    <HomeDepartments giftUrl={gift && `/products/${encodeURIComponent(gift.slug)}`} />
    {failed && <div className="home-retry" role="status">
      <p>{i18n.t('Failed to load products')}</p>
      <button type="button" className="home-line" onClick={() => { setFailed(false); setRevision(n => n + 1) }}>{i18n.t('Retry')}</button>
    </div>}
    <HomeCollection products={featured ?? (failed ? [] : undefined)} />
    <HomeOils groups={oils} />
    {gift && <HomeDiscovery gift={gift} perfumes={perfumes} />}
  </>
}

export function HomePage() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  // React replaces this element on the first render. Later visits fetch the current publication.
  const [opening] = useState(() => {
    const snapshot = document.getElementById('published-home')?.textContent
    return snapshot ? JSON.parse(snapshot) as HomeOpening : undefined
  })
  const [hero, setHero] = useState<HomeHero | null | undefined>(opening?.hero)
  useEffect(() => {
    if (hero !== undefined) return
    const ac = new AbortController()
    getHomeHero(ac.signal).catch(() => null).then(data => {
      if (!ac.signal.aborted) setHero(data?.desk ? data : null)
    })
    return () => ac.abort()
  }, [hero])

  return <div className="home-page">
    <Seo title={i18n.t('Home')} description={i18n.t('Premium oud, bakhoor, and perfume oils in Kuwait')}
      image={`${import.meta.env.VITE_SITE_URL || 'https://albaharperfumes.com'}${hero?.desk.poster?.url ?? '/g1/horizon.webp'}`} />
    {hero === undefined ? <div className="home-hero" aria-busy="true" /> : <HomeHeroView hero={hero} locale={locale} initialTarget={opening?.target} />}
    <Catalogue />
    <div className="home-more">
      <ServicesSection />
      <WhyChooseUs />
      <InstagramFeed />
      <CustomerReviews />
      <FAQ />
    </div>
  </div>
}
