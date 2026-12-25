import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLingui } from '@lingui/react'
import type { PlaybackState } from '../../../components/HomeFilm'
import { HomeContent } from '../../HomePage'
import { CampaignContent } from '../../CampaignPage'
import { PreviewWishlist } from '../../../contexts/WishlistContext'
import { useAdminFetch } from '../../../hooks/useAdminFetch'
import { getPageEditor, readPagePreview, type Bilingual, type HomeViewSection } from '../../../lib/api/homepage'
import { GiftContext, useShopDepartments } from '../../../components/useShopDepartments'
import { Choice, type Language, type Slot } from './CampaignMedia'
import { useLocale } from '../../../contexts/LocaleContext'

// A campaign page passes its search title. The homepage adds the catalogue around its sections.
function PreviewContent({ campaign, ...props }: React.ComponentProps<typeof HomeContent> & { campaign?: Bilingual }) {
  const { locale } = useLocale()
  const { gift } = useShopDepartments(true, true)
  return <PreviewWishlist><GiftContext.Provider value={gift}>
    <div className="storefront" onClickCapture={e => { if ((e.target as Element).closest('a')) e.preventDefault() }}>
      {campaign ? <CampaignContent sections={props.sections} title={campaign[locale]} preview /> : <HomeContent {...props} preview />}
    </div>
  </GiftContext.Provider></PreviewWishlist>
}

export function StaffPreview({ token, slug }: { token: string; slug?: string }) {
  const { i18n } = useLingui()
  const { data, loading } = useAdminFetch(async signal => {
    const [sections, page] = await Promise.all([readPagePreview(token, signal, slug), slug ? getPageEditor(slug, signal) : null])
    return { sections, campaign: page?.kind === 'campaign' ? page.search?.title : undefined }
  }, [token, slug])
  if (loading) return <div className="he-loading" role="status" aria-label={i18n.t('Loading...')} />
  if (!data) return <p className="p-6" role="alert">{i18n.t('Preview unavailable. Ask an editor for a new link.')}</p>
  return <PreviewContent {...data} />
}

// Keep the frame's actual viewport at the reference device size. Scaling only
// the outer element preserves responsive images, viewport units and text fit.
function Device({ phone, language, title, children }: { phone: boolean; language: Language; title: string; children: React.ReactNode }) {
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
      const available = Math.max(300, window.innerHeight - 280)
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
  return <div className="he-stage" ref={stage} data-phone={phone}>
    <div style={{ width: scale * width, height: scale * height }}>
      <iframe title={title} style={{ width, height, transform: `scale(${scale})` }}
        ref={mountFrame} onLoad={e => mountFrame(e.currentTarget)} />
      {doc && createPortal(children, doc.body)}
    </div>
  </div>
}

export function HeroPreview({ sections, campaign, language, screen, select, live, compare, toggle }: {
  sections: HomeViewSection[]; campaign?: Bilingual; language: Language; screen: Slot; select: (screen: Slot) => void
  live: boolean; compare: boolean; toggle?: () => void
}) {
  const { i18n } = useLingui()
  const phone = screen === 'mobile'
  // The products and reviews can arrive after staff open the preview.
  useLayoutEffect(() => document.getElementById('he-review-title')?.focus({ preventScroll: true }), [])
  return <section className="he-review" aria-labelledby="he-review-title">
    <div className="he-heading">
      <h2 id="he-review-title" tabIndex={-1}>{live || !compare ? i18n.t('Published') : i18n.t('Draft preview')}</h2>
      <Choice options={[[ 'desk', i18n.t('Desktop') ], [ 'mobile', i18n.t('Phone') ]]} value={screen} select={select} />
    </div>
    <PreviewFrame key={`${live}:${screen}`} visible={sections} campaign={campaign} language={language} phone={phone} compare={compare} live={live} toggle={toggle} />
  </section>
}

function FilmAction({ playback, state, label }: { playback: HTMLButtonElement; state?: PlaybackState; label: string }) {
  const { i18n } = useLingui()
  const row = useRef<HTMLDivElement>(null)
  const canPause = state === 'starting' || state === 'playing'
  useLayoutEffect(() => {
    if (row.current?.contains(document.activeElement)) row.current.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [state])
  function activate() {
    const stage = playback.closest('.home-hero-stage')
    const frame = playback.ownerDocument.defaultView
    if (stage && frame && !canPause) {
      // Scroll only the preview. scrollIntoView would also move the editor's focused control.
      const { top, height } = stage.getBoundingClientRect()
      frame.scrollBy({ top: top + (height - frame.innerHeight) / 2, behavior: 'instant' })
    }
    playback.click()
  }
  return <div ref={row} className="he-film-row">
    <button type="button" className="he-text he-film-action" onClick={activate}>
      {state === 'failed' ? i18n.t('Retry') : canPause ? i18n.t('Pause') : i18n.t('Play preview')}{label}
    </button>
    {state === 'failed' && <p role="status">{i18n.t('Video unavailable. Showing the photo.')}</p>}
  </div>
}

function PreviewFrame({ visible, campaign, language, phone, compare, live, toggle }: {
  visible: HomeViewSection[]; campaign?: Bilingual; language: Language; phone: boolean; compare: boolean; live: boolean; toggle?: () => void
}) {
  const { i18n } = useLingui()
  const [buttons, setButtons] = useState<Record<number, HTMLButtonElement>>({})
  const [states, setStates] = useState<Record<number, PlaybackState>>({})
  const controls = useMemo(() => visible.map((_, index) => ({
    playbackRef(button: HTMLButtonElement | null) {
      if (button) setButtons(prev => ({ ...prev, [index]: button }))
    },
    onPlaybackChange(state: PlaybackState) {
      setStates(prev => prev[index] === state ? prev : { ...prev, [index]: state })
    },
  })), [visible])
  const multiple = Object.keys(buttons).length > 1
  return <>
    <Device phone={phone} language={language} title={campaign ? i18n.t('Page preview') : i18n.t('Homepage preview')}>
      <div className="he-mark" data-overlay={!campaign && visible[0]?.type === 'hero'}><img src="/g1/crest.png" width="40" height="56" alt="" />
        {i18n.t('Al Bahar Perfumes')}</div>
      <PreviewContent sections={visible} campaign={campaign} filmControls={index => controls[index]} />
    </Device>
    <div className="he-note">
      <p><bdi dir="ltr">{phone ? '390 × 844' : '1440 × 900'}</bdi> · {i18n.t('Staff only')}</p>
      {visible.map((s, index) => {
        const playback = buttons[index], state = states[index]
        if (s.type !== 'hero' || !playback) return null
        return <FilmAction key={index} playback={playback} state={state}
          label={multiple ? ` · ${index + 1}. ${s.content[language].title}` : ''} />
      })}
      {toggle && <button type="button" className="he-text" disabled={!compare} onClick={toggle}>{live ? i18n.t('Show draft') : i18n.t('Show published')}</button>}
    </div>
  </>
}
