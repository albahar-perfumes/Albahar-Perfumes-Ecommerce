import { useContext, useEffect, useLayoutEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useLocale } from '../contexts/LocaleContext'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { getHomeSections, originalSections, type HomeProduct, type HomeViewSection } from '../lib/api/homepage'
import type { HomeOpening } from '../../../server/lib/homepage'
import { HomeSectionView } from '../components/HomeSections'
import { HomeDepartments } from '../components/HomeDepartments'
import { GiftContext } from '../components/useShopDepartments'
import { HomeCollection, HomeDiscovery } from '../components/HomeCollection'
import { HomeOils } from '../components/HomeOils'
import { getFeaturedProducts, getProducts } from '../lib/api/products'
import type { Product } from '../lib/types'
import { returnedToControl } from '../lib/shopNavigation'
import { removeServedTags } from '../lib/servedTags'
import { Seo } from '../components/Seo'
import { ServicesSection } from '../components/ServicesSection'
import { WhyChooseUs } from '../components/WhyChooseUs'
import { InstagramFeed } from '../components/InstagramFeed'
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

function Catalogue({ preview }: { preview?: boolean }) {
  const { i18n } = useLingui()
  const { hash, search, key } = useLocation()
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
    if (!ready || (hash !== '#compare' && hash !== '#discovery') || returnedToControl(key)) return
    const target = document.getElementById(hash.slice(1))
    if (!target) return
    target.focus({ preventScroll: true })
    window.scrollTo({ top: window.scrollY + target.getBoundingClientRect().top, behavior: 'instant' })
  }, [hash, ready, key])

  return <>
    <HomeDepartments giftUrl={giftUrl} />
    <div inert={preview}>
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
    </div>
  </>
}

export function HomeContent({ sections, target, preview, filmControls }: {
  sections: HomeViewSection[]; target?: HomeOpening<HomeProduct>['target']; preview?: boolean
  filmControls?: (index: number) => Pick<React.ComponentProps<typeof HomeSectionView>, 'playbackRef' | 'onPlaybackChange'>
}) {
  const { locale } = useLocale()
  // Keep the fixed G1 catalogue and services ahead of the closing FAQs and reviews.
  // Staff can move either above the campaign without changing the order of their sections.
  const split = sections.findLastIndex(s => s.type !== 'faq' && s.type !== 'reviews') + 1
  const render = (section: HomeViewSection, index: number) => <HomeSectionView key={index} section={section}
    locale={locale} preview={preview} initialTarget={index === 0 ? target : undefined} {...filmControls?.(index)} />
  return <div className="home-page" data-opening={sections[0]?.type ?? 'catalogue'}>
    {sections.slice(0, split).map(render)}
    <Catalogue preview={preview} />
    <div className="home-more" inert={preview}>
      <ServicesSection />
      <WhyChooseUs />
      <InstagramFeed />
    </div>
    {sections.slice(split).map((section, index) => render(section, split + index))}
  </div>
}

export function HomePage() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  // React replaces this element on the first render. Later visits fetch the current publication.
  const [opening] = useState(() => {
    const snapshot = document.getElementById('published-home')?.textContent
    return snapshot ? JSON.parse(snapshot) as HomeOpening<HomeProduct> : undefined
  })
  const [sections, setSections] = useState<HomeViewSection[] | undefined>(opening?.sections)
  useEffect(() => {
    if (sections !== undefined) return
    const ac = new AbortController()
    getHomeSections(ac.signal).catch(() => null).then(data => {
      if (!ac.signal.aborted) setSections(data ?? originalSections())
    })
    return () => ac.abort()
  }, [sections])

  useLayoutEffect(removeServedTags, [])
  const search = opening?.search
  const hero = sections?.[0]?.type === 'hero' ? sections[0].content : null
  return <>
    <Seo title={search?.title[locale] ?? i18n.t('Home')} exact={!!search}
      description={search ? search.description[locale].trim() : i18n.t('Premium oud, bakhoor, and perfume oils in Kuwait')}
      image={`${import.meta.env.VITE_SITE_URL || 'https://albaharperfumes.com'}${hero?.desk.poster?.url ?? '/g1/horizon.webp'}`} />
    {sections ? <HomeContent sections={sections} target={opening?.target} /> :
      <div className="min-h-[100dvh]"><div className="home-hero" aria-busy="true" /></div>}
  </>
}
