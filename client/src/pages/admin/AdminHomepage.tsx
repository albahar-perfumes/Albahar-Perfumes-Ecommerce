import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'
import { useAuth } from '../../contexts/AuthContext'
import { useLocale } from '../../contexts/LocaleContext'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { HttpError } from '../../lib/api/core'
import {
  createHomepagePreview, getHomepageEditor, houseHero, updateHomepage, uploadHomepageMedia,
  type HomeHero, type HomepageEditor,
} from '../../lib/api/homepage'
import { CampaignMedia, type FileKind, type Language, type Slot } from './homepage/CampaignMedia'
import { CampaignCopy } from './homepage/CampaignCopy'
import { HeroPreview, StaffPreview } from './homepage/HeroPreview'
import './homepage/editor.css'

export default function AdminHomepage() {
  const { locale, setLocale } = useLocale()
  const { i18n } = useLingui()
  const [language, setLanguage] = useState<Language>(locale)
  const token = new URLSearchParams(useLocation().hash.slice(1)).get('preview')
  const other = locale === 'ar' ? 'en' : 'ar'
  return <div className="he-page">
    <title>{token ? i18n.t('Draft preview') : i18n.t('Homepage editor')}</title>
    <meta name="robots" content="noindex,nofollow,noarchive" />
    <div className="he-editor">
      <header className="he-bar">
        <h1><img src="/g1/crest.png" width="30" height="40" alt="" />{token ? i18n.t('Draft preview') : i18n.t('Homepage editor')}</h1>
        <a href="/admin" className="he-back" aria-label={i18n.t('Back to admin')}>
          <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
            <path d="M20 12H4m7-7-7 7 7 7" />
          </svg>
          <span>{i18n.t('Back to admin')}</span>
        </a>
        <button type="button" lang={other} aria-label={locale === 'ar' ? i18n.t('Switch to English') : i18n.t('Switch to Arabic')}
          onClick={() => { setLanguage(other); setLocale(other) }}>{other === 'en' ? 'English' : 'العربية'}</button>
        <a href="/" target="_blank" rel="noopener noreferrer">{i18n.t('Open shop')}</a>
      </header>
      {token === null && <LoadEditor language={language} setLanguage={setLanguage} />}
    </div>
    {token !== null && <StaffPreview key={token} token={token} language={locale} />}
  </div>
}

type CaptionLanguage = { language: Language; setLanguage: (language: Language) => void }

function LoadEditor(props: CaptionLanguage) {
  const { data, error, loading, reload } = useAdminFetch(getHomepageEditor)
  if (loading) return <div className="he-loading" role="status" aria-label={i18n.t('Loading...')} />
  if (!data || error) return <div className="p-6">
    <p role="alert">{i18n.t('Could not open the homepage editor. Check your access and try again.')}</p>
    <button type="button" className="he-text" onClick={reload}>{i18n.t('Retry')}</button>
  </div>
  return <Editor initial={data} reload={reload} {...props} />
}

function messages() {
  return {
    published: i18n.t('Showing the published homepage.'), loaded: i18n.t('Saved draft reopened. The shop is unchanged.'),
    changed: i18n.t('Unsaved changes. Only you can see this preview.'), saved: i18n.t('Draft saved.'),
    live: i18n.t('Homepage published in both languages.'), restored: i18n.t('Previous version restored as a draft. Publish to update the shop.'),
    discarded: i18n.t('Draft discarded. Showing the published version.'), saving: i18n.t('Saving...'), checking: i18n.t('Checking the file...'),
    conflict: i18n.t('Another editor saved changes. Reload to open the latest version.'),
    invalid: i18n.t('Check the captions, media and destination before saving.'),
    failed: i18n.t('Could not confirm the change. Check your connection and reload.'),
    required: i18n.t('Complete the title, button and image description in both languages.'),
    film: i18n.t('Choose a video for the main campaign or switch to Photo.'),
    newPhoto: i18n.t('Check both captions and the link. Add image descriptions before publishing.'),
    imageError: i18n.t('Choose a JPG, PNG or WebP image at least 240 px on each side, up to 32 megapixels.'),
    videoError: i18n.t('Choose an MP4 or WebM video between 1 and 60 seconds, up to 4K.'),
    empty: i18n.t('This file is empty. Choose another file.'),
    bigPhoto: i18n.t('Choose an image no larger than 8 MB.'), bigVideo: i18n.t('Choose a video no larger than 40 MB.'),
    proxy: i18n.t('The server rejected this file size. Choose a smaller file or contact the administrator.'),
    upload: i18n.t('Could not upload this file. Try again or choose another file.'),
    link: i18n.t('Only staff with editing access can open this link. It expires in 15 minutes or at the next save.'),
  }
}

type Status = keyof ReturnType<typeof messages>
type Action = 'draft' | 'publish' | 'restore' | 'discard'
type Confirmation = { action: 'publish' | 'discard' | 'replace' | 'reload'; accept: () => void }

function Editor({ initial, reload, language, setLanguage }: CaptionLanguage & { initial: HomepageEditor; reload: () => void }) {
  useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const [page, setPage] = useState(initial)
  const [hero, setHero] = useState(initial.draft ?? initial.published ?? houseHero)
  const [screen, setScreen] = useState<Slot>(() => window.matchMedia('(max-width:810px)').matches ? 'mobile' : 'desk')
  const [slot, setSlot] = useState<Slot>(hero.mobile ? screen : 'desk')
  const [busy, setBusy] = useState(false)
  const [live, setLive] = useState(false)
  const [link, setLink] = useState('')
  const [status, setStatus] = useState<Status>(initial.draft ? 'loaded' : 'published')
  const [announcement, setAnnouncement] = useState(0)
  const [confirmation, setConfirmation] = useState<Confirmation>()
  const [stale, setStale] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const returnFocus = useRef<Element | null>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const save = useRef<HTMLButtonElement>(null)
  const dirty = hero !== (page.draft ?? page.published ?? houseHero)
  const compare = dirty || !!page.draft
  const publishedBy = page.publishedBy
  const otherAuthor = page.updated && page.updated.id !== user?.id ? page.updated : null

  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (!dialog.current?.open) save.current?.click()
      }
    }
    function leave(event: BeforeUnloadEvent) { event.preventDefault() }
    document.addEventListener('keydown', keys)
    if (dirty) window.addEventListener('beforeunload', leave)
    return () => { document.removeEventListener('keydown', keys); window.removeEventListener('beforeunload', leave) }
  }, [dirty])

  function change(next: HomeHero) {
    setHero(next); setStatus('changed'); setLive(false); setLink('')
  }
  function ask(action: Confirmation['action'], accept: () => void, target = document.activeElement) {
    returnFocus.current = target
    setConfirmation({ action, accept })
  }
  useEffect(() => {
    if (confirmation) dialog.current?.showModal()
  }, [confirmation])
  function replace(accept: () => void, target = document.activeElement) {
    if (compare || page.published) ask('replace', accept, target)
    else accept()
  }
  function reset(next: HomeHero) {
    replace(() => { change(next); setSlot(next.mobile ? screen : 'desk') })
  }
  function focusAfter(target: Element | null) {
    requestAnimationFrame(() => {
      if (dialog.current?.open) return
      if (target instanceof HTMLElement && target.isConnected && !target.matches(':disabled')) target.focus({ preventScroll: true })
      else feedback.current?.focus({ preventScroll: true })
    })
  }
  function handleError(error: unknown) {
    if (error instanceof HttpError && error.status === 409) { setStale(true); setStatus('conflict') }
    else setStatus(error instanceof HttpError && error.status === 422 ? 'invalid' : 'failed')
  }
  async function persist(action: Action) {
    const active = document.activeElement
    const selection = active instanceof HTMLInputElement ? [active.selectionStart, active.selectionEnd] : null
    setBusy(true); setStatus('saving')
    try {
      const result = await updateHomepage(action, page.revision, action === 'draft' || action === 'publish' ? hero : undefined)
      const next = result.draft ?? result.published ?? houseHero
      setPage(result); setHero(next); setLive(false); setLink('')
      if (!next.mobile) setSlot('desk')
      setStatus(({ draft: 'saved', publish: 'live', restore: 'restored', discard: 'discarded' } as const)[action])
    } catch (error) { handleError(error) }
    finally {
      setBusy(false); focusAfter(active)
      if (active instanceof HTMLInputElement && selection && selection[0] !== null) {
        requestAnimationFrame(() => active.setSelectionRange(selection[0], selection[1]))
      }
    }
  }
  function publish() {
    if (hero.kind === 'video' && !hero.desk.video) {
      setSlot('desk'); setStatus('film')
      requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.he-file button')?.focus())
      return
    }
    for (const lang of ['ar', 'en'] as const) {
      for (const field of ['title', 'cta', 'alt'] as const) {
        if (hero[lang][field].trim()) continue
        setLanguage(lang); setStatus('required')
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`.he-copy input[name=${field}]`)?.focus())
        return
      }
    }
    ask('publish', () => persist('publish'))
  }
  async function createLink() {
    setBusy(true)
    try {
      const { token } = await createHomepagePreview(page.revision)
      setLink(`/admin/homepage#preview=${encodeURIComponent(token)}`); setStatus('link')
    } catch (error) { handleError(error) }
    finally { setBusy(false) }
  }
  async function choose(file: File, kind: FileKind) {
    const video = kind === 'video'
    const formats = video ? ['video/mp4', 'video/webm'] : ['image/jpeg', 'image/png', 'image/webp']
    const invalid = video ? 'videoError' : 'imageError'
    setAnnouncement(n => n + 1)
    if (!file.size) return setStatus('empty')
    if (!formats.includes(file.type)) return setStatus(invalid)
    if (file.size > (video ? 40 : 8) * 1024 * 1024) return setStatus(video ? 'bigVideo' : 'bigPhoto')
    const active = document.activeElement
    const old = hero[slot] ?? hero.desk
    const posterOnly = !video && !!old.video && !!old.poster
    const newCampaign = !posterOnly && (slot === 'desk' || !hero.desk.poster)
    const prior = status
    setBusy(true); setStatus('checking')
    try {
      const crop = await uploadHomepageMedia(file)
      if (posterOnly) crop.video = old.video
      if (newCampaign) {
        setStatus(prior)
        replace(() => {
          change({ ...hero, desk: slot === 'desk' ? crop : { ...crop, video: null },
            mobile: hero.mobile && (slot === 'mobile' ? crop : { ...crop, video: null }), destination: { type: 'all' },
            ar: { title: 'تشكيلة البحر', cta: 'تسوّق التشكيلة', alt: '' },
            en: { title: 'The house collection', cta: 'Shop the collection', alt: '' },
          })
          setStatus('newPhoto')
        }, active)
      } else change({ ...hero, [slot]: crop })
    } catch (error) {
      const code = error instanceof HttpError ? error.status : 0
      setStatus(code === 413 ? 'proxy' : code === 422 ? invalid : 'upload')
    } finally { setBusy(false); focusAfter(active) }
  }
  const confirmations = {
    publish: [i18n.t('Publish this homepage?'), i18n.t('Both languages will update in the shop. You can restore the previous version.'), i18n.t('Publish')],
    discard: [i18n.t('Discard draft?'), i18n.t('This removes all edits, including the saved draft.'), i18n.t('Discard')],
    replace: [i18n.t('Replace current edits?'), i18n.t('This replaces the captions and media in both languages. The shop stays unchanged until you publish.'), i18n.t('Replace')],
    reload: [i18n.t('Reload the editor?'), i18n.t('Unsaved changes will be lost.'), i18n.t('Reload')],
  }
  const [title, explanation, verb] = confirmations[confirmation?.action ?? 'publish']
  const label = messages()
  return <>
    <div className="he-workspace">
      <HeroPreview hero={live ? page.published ?? houseHero : hero} language={language} screen={screen} select={setScreen}
        live={live} compare={compare} toggle={() => setLive(!live)} />
      <form onSubmit={e => e.preventDefault()}>
        <fieldset disabled={busy}>
          {otherAuthor && <p role="alert" className="he-warning">{i18n.t('{name} has an unpublished draft. Saving will replace it.', { name: otherAuthor[`name_${locale}`] })}</p>}
          <CampaignMedia hero={hero} change={change} slot={slot} select={next => { setSlot(next); setScreen(next); setLive(false) }} reset={reset} choose={choose} />
          <CampaignCopy hero={hero} change={change} language={language} select={setLanguage} />
          <section className="he-group">
            <h2>{i18n.t('Publication')}</h2>
            {publishedBy && <p>{i18n.t('Published by {name} on {date}', {
              name: publishedBy[`name_${locale}`], date: new Date(publishedBy.at).toLocaleString(locale),
            })}</p>}
            <div className="he-links">
              {page.canRestore && <button type="button" className="he-text" disabled={stale}
                onClick={() => compare ? ask('replace', () => persist('restore')) : persist('restore')}>{i18n.t('Restore previous version')}</button>}
              {page.draft && !dirty && <button type="button" className="he-text" disabled={stale} onClick={createLink}>{i18n.t('Create preview link')}</button>}
              {link && <a className="he-text" href={link} target="_blank" rel="noopener noreferrer">{i18n.t('Open preview')}</a>}
            </div>
          </section>
        </fieldset>
      </form>
    </div>
    <div className="he-publish">
      <div className="he-status">
        <div role="status" tabIndex={-1} ref={feedback} aria-live="polite"><span key={announcement}>{label[stale ? 'conflict' : status]}</span></div>
        {stale && <button type="button" className="he-text" onClick={() => ask('reload', reload)}>{i18n.t('Reload')}</button>}
        <button type="button" className="he-text he-jump" onClick={() => {
          setLive(false); window.scrollTo(0, 0); document.getElementById('he-review-title')?.focus({ preventScroll: true })
        }}>{screen === 'mobile' ? i18n.t('Preview phone') : i18n.t('Preview desktop')}</button>
      </div>
      <div className="he-buttons">
        <button type="button" className="he-text" disabled={busy || stale || !compare} onClick={() => ask('discard', () => persist('discard'))}>{i18n.t('Discard')}</button>
        <button type="button" className="he-outline" ref={save} disabled={busy || stale || !dirty} onClick={() => persist('draft')}>{i18n.t('Save draft')}</button>
        <button type="button" className="he-primary" disabled={busy || stale || !compare} onClick={publish}>{i18n.t('Publish')}</button>
      </div>
    </div>
    <dialog ref={dialog} aria-modal={confirmation ? true : undefined} aria-labelledby="he-question" aria-describedby="he-explanation" onClose={() => {
      if (confirmation?.action === 'replace') focusAfter(returnFocus.current)
      setConfirmation(undefined)
    }}>
      <h2 id="he-question">{title}</h2><p id="he-explanation">{explanation}</p>
      <div className="he-buttons">
        <button type="button" className="he-text" onClick={() => dialog.current?.close()}>{i18n.t('Cancel')}</button>
        <button type="button" className="he-primary" onClick={() => { dialog.current?.close(); confirmation?.accept() }}>{verb}</button>
      </div>
    </dialog>
  </>
}
