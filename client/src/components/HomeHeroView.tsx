import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react'
import { Link } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useSettings } from '../contexts/SettingsContext'
import { HomeFilm } from './HomeFilm'
import { houseHero, type HomeHero, type HeroDestination, type HeroTarget } from '../../../server/lib/homepage'
import { getCategories, getProduct, getProducts } from '../lib/api/products'
import { HomeArrow, HomeLabels, HomeOffer } from './HomeOffer'
import './home-hero.css'

interface HeroProps {
  hero: HomeHero | null
  locale: 'ar' | 'en'
  preview?: boolean
  initialTarget?: HeroTarget | null
  playbackRef?: Ref<HTMLButtonElement>
  onPlayingChange?: (playing: boolean) => void
}

async function resolveTarget(type: HeroDestination['type'], id: number, signal: AbortSignal): Promise<HeroTarget | null> {
  if (type === 'all') return { path: '/products' }
  if (type === 'category') {
    const category = (await getCategories(signal)).find(c => c.id === id)
    return category ? { path: `/products?category_slug=${encodeURIComponent(category.slug)}` } : null
  }
  const product = type === 'house'
    ? (await getProducts({ sku: 'MUSK-SAFFRON', limit: '1' }, signal)).find(p => p.sku === 'MUSK-SAFFRON')
    : await getProduct(id, signal)
  if (!product?.slug || (type === 'product' && product.id !== id)) return null
  return { path: `/products/${encodeURIComponent(product.slug)}`, product }
}

function HeroAction({ destination, locale, cta, original, initialTarget }: Pick<HeroProps, 'locale' | 'initialTarget'> & {
  destination: HeroDestination; cta: string; original: boolean
}) {
  const { i18n } = useLingui()
  const [target, setTarget] = useState(initialTarget)
  const [restoreFocus] = useState(() => document.activeElement?.id === 'opening-link')
  const link = useRef<HTMLAnchorElement>(null)
  useLayoutEffect(() => {
    if (restoreFocus) link.current?.focus({ preventScroll: true })
  }, [restoreFocus])
  const { type } = destination
  const id = 'id' in destination ? destination.id : 0
  useEffect(() => {
    if (initialTarget !== undefined) return
    const ac = new AbortController()
    resolveTarget(type, id, ac.signal).catch(() => null).then(result => {
      if (!ac.signal.aborted) setTarget(result)
    })
    return () => ac.abort()
  }, [type, id, initialTarget])

  const showScent = original && type === 'house' && target !== null
  return <>
    {showScent && <p className="home-scent">{i18n.t('Warm saffron and white musk')}</p>}
    <div className="home-action" aria-busy={target === undefined}>
      {target?.product && <HomeOffer product={target.product} locale={locale} />}
      {target !== undefined && <Link ref={link} to={target?.path ?? '/products'} className="home-primary">
        <span>{target ? cta : i18n.t('Browse products')}</span><HomeArrow />
      </Link>}
    </div>
  </>
}

// Staff can edit the title independently of the artwork. Fit it above the bottle
// or in the shaded area of a replacement photo, including after fonts arrive.
function HeroTitle({ title, house, standard }: { title: string; house: boolean; standard: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const heading = ref.current
    const stage = heading?.closest('section')
    const win = heading?.ownerDocument.defaultView
    if (standard || !heading || !stage || !win) return
    function fit() {
      if (!heading || !stage || !win) return
      heading.style.removeProperty('font-size')
      const height = stage.clientHeight
      const max = house && win.matchMedia('(max-width: 660px)').matches
        ? Math.min(height * .158, height * .28 - 70) : height * (house ? .42 : .28)
      let size = parseFloat(win.getComputedStyle(heading).fontSize)
      while (size > 18 && heading.offsetHeight > max) {
        size -= 2
        heading.style.fontSize = `${size}px`
      }
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(stage)
    void heading.ownerDocument.fonts.ready.then(() => { if (heading.isConnected) fit() })
    return () => observer.disconnect()
  }, [title, house, standard])

  const [first, last] = title.split(' ')
  return <h1 ref={ref} className="home-headline" aria-label={title}>
    {standard ? <><span>{first}</span> <span>{last}</span></> : title}
  </h1>
}

export function HomeHeroView(props: HeroProps) {
  return <HomeLabels locale={props.preview ? props.locale : undefined}><Campaign {...props} /></HomeLabels>
}

function Campaign({ hero, locale, preview, initialTarget, playbackRef, onPlayingChange }: HeroProps) {
  const { settings } = useSettings()
  const campaign = hero ?? houseHero
  const { title, cta, alt } = campaign[locale]
  const [stage, setStage] = useState<HTMLElement | null>(null)
  const [phone, setPhone] = useState<boolean>()
  const stopped = useRef(false)
  useLayoutEffect(() => {
    // A portal into the editor's iframe has a different viewport from its host.
    const media = stage?.ownerDocument.defaultView?.matchMedia('(max-width: 660px)')
    if (!media) return
    const change = () => setPhone(media.matches)
    change()
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [stage])
  const crop = (phone ? campaign.mobile : null) ?? campaign.desk
  const house = !crop.poster
  const poster = crop.poster?.url ?? (phone ? '/g1/portrait.webp' : '/g1/horizon.webp')
  const canPlay = campaign.kind === 'video' && (preview || settings?.homepageVideoEnabled === true)
  const { destination, shade } = campaign
  const standard = house && title === houseHero[locale].title
  const style = {
    '--home-focus': `${crop.x}% ${crop.y}%`,
    '--home-shade': shade / 100,
    '--home-tint': (shade - 66) / 100,
  } as CSSProperties
  return <section ref={setStage} aria-label={title} lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'}
    className="home-hero" data-house={house} data-preview={preview} style={style}>
    <div className="home-scene">
      <picture>
        <source media="(max-width: 660px)" srcSet={(campaign.mobile ?? campaign.desk).poster?.url ?? '/g1/portrait.webp'} />
        <img src={campaign.desk.poster?.url ?? '/g1/horizon.webp'} width="4400" height="1000" alt={alt}
          fetchPriority="high" loading="eager" onError={e => { e.currentTarget.hidden = true }} onLoad={e => { e.currentTarget.hidden = false }} />
      </picture>
    </div>
    <div className="home-caption">
      <HeroTitle key={String(standard)} title={title} house={house} standard={standard} />
      <HeroAction key={`${destination.type}:${'id' in destination ? destination.id : ''}`} destination={destination} locale={locale} cta={cta} original={house} initialTarget={initialTarget} />
    </div>
    {canPlay && phone !== undefined && crop.video && <HomeFilm key={`${phone}:${crop.video}:${poster}`}
      source={crop.video} poster={poster} manualOnly={phone || !!preview} stopped={stopped}
      playbackRef={playbackRef} onPlayingChange={onPlayingChange} />}
  </section>
}
