import { useContext, useEffect, useLayoutEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useLocale } from '../contexts/LocaleContext'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { getHomeHero, type HomeHero } from '../lib/api/homepage'
import type { HomeOpening } from '../../../server/lib/homepage'
import { HomeHeroView } from '../components/HomeHeroView'
import { HomeDepartments } from '../components/HomeDepartments'
import { GiftContext } from '../components/useShopDepartments'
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

const oilDepartments = ['oud-oils', 'musk-oils', 'flower-oils']

async function loadOils(wanted: number[], signal: AbortSignal) {
  const groups = await Promise.all(oilDepartments.map(category_slug => getProducts({ category_slug, limit: '100' }, signal)))
  const missing = wanted.filter(id => !groups.some(group => group.some(product => product.id === id)))
  if (!missing.length) return groups
  // Only full departments can have a linked or saved oil beyond the first page.
  return Promise.all(groups.map(async (products, index) => {
    if (products.length < 100) return products
    const extra = await getProducts({ category_slug: oilDepartments[index], ids: missing.join(','), limit: String(missing.length) }, signal)
    return products.concat(extra.filter(item => missing.includes(item.id) && item.category_id === products[0].category_id))
  }))
}

function Catalogue() {
  const { i18n } = useLingui()
  const { hash, search } = useLocation()
  const [saved, setSaved] = useLocalStorage<number[]>('home-oils', [])
  // Keep the source list stable as the shopper changes rows and consumes the shortcut.
  const [wanted] = useState(() => {
    const ids = Array.isArray(saved) ? saved.slice(0, 3) : []
    ids.push(Number(new URLSearchParams(search).get('compare')))
    return [...new Set(ids.filter(id => Number.isSafeInteger(id) && id > 0))]
  })
  const [featured, setFeatured] = useState<Product[]>()
  const { discovery: gift, giftUrl, failed: giftFailed, retry: retryGift } = useContext(GiftContext)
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
    getProducts({ category_slug: 'perfumes', limit: '100' }, signal).then(data => {
      if (!signal.aborted) setPerfumes(data)
    }).catch(failed)
    loadOils(wanted, signal).then(groups => {
      if (!signal.aborted) setOils(groups)
    }).catch(failed)
    return () => ac.abort()
  }, [revision, wanted])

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
    <HomeDepartments giftUrl={giftUrl} />
    {(failed || giftFailed) && <div className="home-retry" role="status">
      <p>{i18n.t('Failed to load products')}</p>
      <button type="button" className="home-line" onClick={() => {
        if (giftFailed) retryGift()
        if (failed) { setFailed(false); setRevision(n => n + 1) }
      }}>{i18n.t('Retry')}</button>
    </div>}
    <HomeCollection products={featured ?? (failed ? [] : undefined)} />
    <HomeOils groups={oils} saved={saved} setSaved={setSaved} />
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
