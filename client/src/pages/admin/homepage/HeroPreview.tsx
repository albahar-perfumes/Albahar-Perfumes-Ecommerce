import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLingui } from '@lingui/react'
import { HomeHeroView } from '../../../components/HomeHeroView'
import type { PlaybackState } from '../../../components/HomeFilm'
import { HomeDepartments } from '../../../components/HomeDepartments'
import { useAdminFetch } from '../../../hooks/useAdminFetch'
import { readHomepagePreview, type HomeHero } from '../../../lib/api/homepage'
import { useShopDepartments } from '../../../components/useShopDepartments'
import { Choice, type Language, type Slot } from './CampaignMedia'

function PreviewDepartments({ language }: { language: Language }) {
  const { gift } = useShopDepartments(true, true)
  return <HomeDepartments locale={language} giftUrl={gift.giftUrl} />
}

export function StaffPreview({ token, language }: { token: string; language: Language }) {
  const { i18n } = useLingui()
  const { data, loading } = useAdminFetch(signal => readHomepagePreview(token, signal), [token])
  if (loading) return <div className="he-loading" role="status" aria-label={i18n.t('Loading...')} />
  if (!data) return <p className="p-6" role="alert">{i18n.t('Preview unavailable. Ask an editor for a new link.')}</p>
  return <div className="storefront">
    <HomeHeroView hero={data} locale={language} preview />
    <PreviewDepartments language={language} />
  </div>
}

// Keep the frame's actual viewport at the reference device size. Scaling only
// the outer element preserves responsive images, viewport units and text fit.
function Device({ phone, language, children }: { phone: boolean; language: Language; children: React.ReactNode }) {
  const stage = useRef<HTMLDivElement>(null)
  const [doc, setDoc] = useState<Document>()
  const mountFrame = useCallback((frame: HTMLIFrameElement | null) => {
    // An empty frame can finish loading before React attaches its load listener.
    const target = frame?.contentDocument
    if (!target) return
    if (!target.body.classList.contains('he-frame')) {
      document.querySelectorAll('style,link[rel="stylesheet"]').forEach(sheet => target.head.append(sheet.cloneNode(true)))
      target.body.className = 'storefront he-frame'
    }
    setDoc(target)
  }, [])
  const [scale, setScale] = useState(0)
  const [width, height] = phone ? [390, 844] : [1440, 900]
  useLayoutEffect(() => {
    const el = stage.current!
    function fit() {
      const available = Math.max(250, window.innerHeight - (window.innerWidth <= 810 ? 382 : 360))
      const room = el.clientWidth - parseFloat(getComputedStyle(el).paddingLeft) * 2
      setScale(Math.max(0, Math.min(1, room / width, available / height)))
    }
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    window.addEventListener('resize', fit)
    return () => { observer.disconnect(); window.removeEventListener('resize', fit) }
  }, [width, height])
  useLayoutEffect(() => {
    if (!doc) return
    doc.documentElement.setAttribute('lang', language)
    doc.documentElement.setAttribute('dir', language === 'ar' ? 'rtl' : 'ltr')
  }, [language, doc])
  const { i18n } = useLingui()
  return <div className="he-stage" ref={stage} data-phone={phone}>
    <div style={{ width: scale * width, height: scale * height }}>
      <iframe title={i18n.t('Homepage preview')} inert tabIndex={-1} style={{ width, height, transform: `scale(${scale})` }}
        ref={mountFrame} onLoad={e => mountFrame(e.currentTarget)} />
      {doc && createPortal(children, doc.body)}
    </div>
  </div>
}

export function HeroPreview({ hero, language, screen, select, live, compare, toggle }: {
  hero: HomeHero; language: Language; screen: Slot; select: (screen: Slot) => void
  live: boolean; compare: boolean; toggle: () => void
}) {
  const { i18n } = useLingui()
  const [playback, setPlayback] = useState<HTMLButtonElement | null>(null)
  const [state, setState] = useState<PlaybackState>('paused')
  const canPause = state === 'starting' || state === 'playing'
  const phone = screen === 'mobile'
  const film = hero.kind === 'video' && ((phone && hero.mobile) || hero.desk).video
  const text = hero[language]
  return <section className="he-review" aria-labelledby="he-review-title">
    <div className="he-heading">
      <h2 id="he-review-title" tabIndex={-1}>{live || !compare ? i18n.t('Published') : i18n.t('Draft preview')}</h2>
      <Choice options={[[ 'desk', i18n.t('Desktop') ], [ 'mobile', i18n.t('Phone') ]]} value={screen} select={select} />
    </div>
    <p className="sr-only" lang={language}>{[text.title, text.alt, text.cta].join(' · ')}</p>
    <Device phone={phone} language={language}>
      <div className="he-mark"><img src="/g1/crest.png" width="40" height="56" alt="" />
        {language === 'ar' ? 'البحر للعطور' : 'Al Bahar Perfumes'}</div>
      <HomeHeroView hero={hero} locale={language} preview playbackRef={setPlayback} onPlaybackChange={setState} />
      <PreviewDepartments language={language} />
    </Device>
    <div className="he-note">
      <p><bdi dir="ltr">{phone ? '390 × 844' : '1440 × 900'}</bdi> · {language === 'ar' ? 'العربية' : 'English'} · {film ? i18n.t('Silent video') : i18n.t('Still photo')}</p>
      {film && playback && <button type="button" className="he-text" onClick={() => playback.click()}>
        {state === 'failed' ? i18n.t('Retry') : canPause ? i18n.t('Pause') : i18n.t('Play preview')}
      </button>}
      <button type="button" className="he-text" disabled={!compare} onClick={toggle}>{live ? i18n.t('Show draft') : i18n.t('Show published')}</button>
    </div>
    {film && state === 'failed' && <p role="status">{i18n.t('Video unavailable. Showing the photo.')}</p>}
  </section>
}
