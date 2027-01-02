import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react'
import { Link } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useSettings } from '../contexts/SettingsContext'
import { HomeFilm, type PlaybackState } from './HomeFilm'
import { destinationPath, houseHero, type HomeHero, type HeroDestination, type HeroTarget } from '../../../server/lib/homepage'
import { getCategories, getProduct, getProducts } from '../lib/api/products'
import { HomeArrow, HomeLabels, HomeOffer } from './HomeOffer'
import './home-hero.css'

interface HeroProps {
  hero: HomeHero | null
  locale: 'ar' | 'en'
  preview?: boolean
  initialTarget?: HeroTarget | null
  playbackRef?: Ref<HTMLButtonElement>
  onPlaybackChange?: (state: PlaybackState) => void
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
  if (!product || (type === 'product' && product.id !== id)) return null
  const path = destinationPath(product.slug)
  return path ? { path, product } : null
}

export function HeroAction({ destination, locale, cta, original, initialTarget, text, banner }: Pick<HeroProps, 'locale' | 'initialTarget'> & {
  destination: HeroDestination; cta: string; original?: boolean; text?: string; banner?: boolean
}) {
  const { i18n } = useLingui()
  const [target, setTarget] = useState(initialTarget)
  const [restoreFocus] = useState(() => initialTarget !== undefined && document.activeElement?.id === 'opening-link')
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

  const showScent = text === undefined && original && type === 'house' && target !== null
  return <>
    {(text || showScent) && <p className="home-scent" data-custom={!!text}>{text ?? i18n.t('Warm saffron and white musk')}</p>}
    <div className="home-action" aria-busy={target === undefined}>
      {!banner && target?.product && <HomeOffer product={target.product} locale={locale} />}
      {target !== undefined && <Link ref={link} to={target?.path ?? '/products'} className="home-primary">
        <span>{target ? cta : i18n.t('Browse products')}</span><HomeArrow />
      </Link>}
    </div>
  </>
}

function HeroTitle({ title, standard }: { title: string; standard: boolean }) {
  const [first, last] = title.split(' ')
  return <h1 className="home-headline" data-edited={!standard || undefined} data-phone-edited={!standard || undefined} aria-label={title}>
    {standard ? <><span>{first}</span> <span>{last}</span></> : title}
  </h1>
}

export function HomeHeroView(props: HeroProps) {
  return <HomeLabels locale={props.preview ? props.locale : undefined}><Campaign {...props} /></HomeLabels>
}

function Campaign({ hero, locale, preview, initialTarget, playbackRef, onPlaybackChange }: HeroProps) {
  const { i18n } = useLingui()
  const { settings } = useSettings()
  const campaign = hero ?? houseHero
  const { title, cta, alt } = campaign[locale]
  const [stage, setStage] = useState<HTMLElement | null>(null)
  const [phone, setPhone] = useState<boolean>()
  const stoppedRef = useRef(false)
  const [filmFailed, setFilmFailed] = useState(false)
  const reportPlayback = useCallback((state: PlaybackState) => {
    setFilmFailed(state === 'failed')
    onPlaybackChange?.(state)
  }, [onPlaybackChange])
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
    className="home-hero" data-house={house} data-phone-house={!((campaign.mobile ?? campaign.desk).poster)} data-preview={preview} style={style}>
    <div className="home-hero-stage">
      <div className="home-scene">
        <picture>
          <source media="(max-width: 660px)" srcSet={(campaign.mobile ?? campaign.desk).poster?.url ?? '/g1/portrait.webp'} />
          <img src={campaign.desk.poster?.url ?? '/g1/horizon.webp'} width={campaign.desk.poster?.width ?? 4400}
            height={campaign.desk.poster?.height ?? 1000} alt={phone ? campaign.mobile?.alt?.[locale] ?? alt : alt}
            fetchPriority="high" loading="eager" onError={e => { e.currentTarget.hidden = true }} onLoad={e => { e.currentTarget.hidden = false }} />
        </picture>
      </div>
      <div className="home-caption">
        <HeroTitle title={title} standard={standard} />
        <HeroAction key={`${destination.type}:${'id' in destination ? destination.id : ''}`} destination={destination} locale={locale} cta={cta}
          text={campaign.text === null ? '' : campaign.text?.[locale]} original={house} initialTarget={initialTarget} />
      </div>
      {canPlay && phone !== undefined && crop.video && <HomeFilm key={`${phone}:${crop.video}:${poster}`}
        source={crop.video} manualOnly={phone || !!preview} stoppedRef={stoppedRef}
        playbackRef={playbackRef} onPlaybackChange={reportPlayback} />}
    </div>
    {filmFailed && <p className="home-film-error" role="status">{i18n.t('Video unavailable. Showing the photo.')}</p>}
  </section>
}
