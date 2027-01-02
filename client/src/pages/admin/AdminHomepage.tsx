import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { Link, useBlocker, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'
import { useAuth } from '../../contexts/AuthContext'
import { useLocale } from '../../contexts/LocaleContext'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { HttpError } from '../../lib/api/core'
import { beforeRouter } from '../../lib/adminApp'
import { getCategories } from '../../lib/api/products'
import { shopImages } from '../../lib/shopImages'
import { ShopPhoto } from '../../components/shop/ShopPhoto'
import {
  createPagePreview, fillSections, getHomepageItems, getPageEditor, getProductChoices, originalSections, pageTooLarge, sectionBooks, sectionLimit, staleProductSection, updatePage, uploadHomepageMedia,
  type HomeHero, type HomeRow, type PageEditor, type HomeSection,
} from '../../lib/api/homepage'
import { CampaignMedia, SectionImages, type FileKind, type Slot } from './homepage/CampaignMedia'
import { Catalogue, focusField, hasImages, InvalidField, measurePublishBar, missingField, newSection } from './homepage/sections'
import { Icon } from './menu/MenuParts'
import { CampaignCopy, Pair } from './homepage/CampaignCopy'
import { BookFields, ReviewFields, RowFields } from './homepage/ItemFields'
import { EditorBar } from './homepage/EditorBar'
import { HeroPreview, StaffPreview } from './homepage/HeroPreview'
import './homepage/editor.css'
import './homepage/sections.css'

/** Edits the sections of the homepage, or of the campaign page in the address. */
export default function AdminHomepage() {
  const { i18n } = useLingui()
  const { slug } = useParams()
  const token = new URLSearchParams(useLocation().hash.slice(1)).get('preview')
  return <div className="he-page">
    <title>{token ? i18n.t('Draft preview') : slug ? `${i18n.t('Edit sections')}: ${slug}` : i18n.t('Homepage editor')}</title>
    <meta name="robots" content="noindex,nofollow,noarchive" />
    <div className="he-editor">
      <EditorBar title={token !== null ? i18n.t('Draft preview') : undefined} />
      {token === null && <LoadEditor key={slug} slug={slug} />}
    </div>
    {token !== null && <StaffPreview key={token} token={token} slug={slug} />}
  </div>
}

function LoadEditor({ slug }: { slug?: string }) {
  const { data, error, loading, reload } = useAdminFetch(signal => getPageEditor(slug, signal), [slug])
  if (loading) return <div className="he-loading" role="status" aria-label={i18n.t('Loading...')} />
  if (!data || error) return <div className="p-6">
    <p role="alert">{slug ? i18n.t('Could not open this page. Check the link and your access, then try again.') : i18n.t('Could not open the homepage editor. Check your access and try again.')}</p>
    <div className="he-links"><button type="button" className="he-text" onClick={reload}>{i18n.t('Retry')}</button>
      {slug && <Link className="he-text" to="/admin/pages">{i18n.t('All pages')}</Link>}</div>
  </div>
  return <Editor initial={data} reload={reload} />
}

function messages(campaign: boolean) {
  return {
    published: campaign ? i18n.t('Showing the published page.') : i18n.t('Showing the published homepage.'), loaded: i18n.t('Saved draft reopened. The shop is unchanged.'),
    changed: i18n.t('Unsaved changes'), saved: i18n.t('Draft saved.'),
    blank: i18n.t('This page has no sections yet.'),
    live: campaign ? i18n.t('Page published in both languages.') : i18n.t('Homepage published in both languages.'), restored: i18n.t('Previous version restored as a draft. Publish to update the shop.'),
    discarded: i18n.t('Draft discarded. Showing the published version.'), saving: i18n.t('Saving...'), checking: i18n.t('Checking the file...'),
    conflict: i18n.t('Another editor saved changes. Reload to open the latest version.'),
    product: i18n.t("We couldn't confirm the selected product. Choose the button destination again before publishing."),
    invalid: i18n.t('Check the captions, media and destination before saving.'),
    failed: i18n.t('Could not confirm the change. Check your connection and reload.'),
    denied: i18n.t('You do not have access to this page. Ask the owner for permission.'),
    tooLarge: campaign ? i18n.t('Shorten the text or remove sections before saving.') : i18n.t('Shorten the homepage or remove sections before saving.'),
    required: i18n.t('Complete the marked field.'), visible: i18n.t('Add or show at least one section.'),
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
type Confirmation = { action: 'publish' | 'discard' | 'replace' | 'reload' | 'remove' | 'overwrite' | 'leave'; accept: () => void }

// Leave out the title and the choices this source ignores, so editing them asks for nothing.
const rowKey = ({ source, ids, category, count }: HomeRow) => JSON.stringify(source === 'chosen'
  ? { source, ids, category: null, count: 4 } : { source, ids: [], category: source === 'category' ? category : null, count })
async function loadItems(sections: HomeSection[], signal: AbortSignal) {
  const keys = [...new Set(sections.flatMap(s => s.type === 'product-row' ? [rowKey(s.content)] : []))]
  const { rows, ...reviews } = await getHomepageItems(keys.map(key => JSON.parse(key) as Omit<HomeRow, 'title'>), signal)
  return { ...reviews, rows: new Map(keys.map((key, i) => [key, rows[i]])) }
}

// Always ask again when the preview opens or changes version. An earlier answer can hold a review that has since lost its approval.
function PreviewItems({ sections, ...props }: Omit<ComponentProps<typeof HeroPreview>, 'sections'> & { sections: HomeSection[] }) {
  const { data, loading, error, reload } = useAdminFetch(signal => loadItems(sections, signal))
  if (error) return <p role="alert">{i18n.t('Failed to load data')} <button type="button" className="he-text" onClick={reload}>{i18n.t('Retry')}</button></p>
  if (loading || !data) return <div className="he-loading" role="status" aria-label={i18n.t('Loading...')} />
  return <HeroPreview {...props} sections={fillSections(sections, row => data.rows.get(rowKey(row)), data.reviews, data.books)} />
}

const original: HomeSection[] = originalSections(), none: HomeSection[] = []
function Editor({ initial, reload }: { initial: PageEditor; reload: () => void }) {
  useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const [page, setPage] = useState(initial)
  // A new campaign page starts empty. The homepage always has its original sections.
  const campaign = page.kind === 'campaign'
  const slug = campaign ? page.slug : undefined
  const defaults = campaign ? none : original
  const canCompare = !campaign || !!page.published
  const [sections, setSections] = useState(initial.draft ?? initial.published ?? defaults)
  const [index, setIndex] = useState(0)
  const current = sections[index]
  const [details, setDetails] = useState(false)
  const [media, setMedia] = useState(false)
  const [adding, setAdding] = useState(false)
  const [preview, setPreview] = useState(false)
  const [screen, setScreen] = useState<Slot>(() => window.matchMedia('(max-width:810px)').matches ? 'mobile' : 'desk')
  const [slot, setSlot] = useState<Slot>('desk')
  const [busy, setBusy] = useState(false)
  const [live, setLive] = useState(false)
  const [link, setLink] = useState('')
  const [status, setStatus] = useState<Status>(initial.draft ? 'loaded' : canCompare ? 'published' : 'blank')
  const [announcement, setAnnouncement] = useState(0)
  const [confirmation, setConfirmation] = useState<Confirmation>()
  const [stale, setStale] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const returnFocus = useRef<Element | null>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const save = useRef<HTMLButtonElement>(null)
  const dirty = sections !== (page.draft ?? page.published ?? defaults)
  const blocker = useBlocker(dirty || busy)
  const navigate = useNavigate()
  // A preview link pasted into the address bar changes only the part after #, so the browser does not ask, and the
  // router cannot stop a move it did not start. Undo the move, then open the link through the router, which asks.
  useEffect(() => {
    if (!dirty && !busy) return
    let link = ''
    return beforeRouter(event => {
      if (link) {
        void navigate(link)
        link = ''
        return true
      }
      const { pathname, search, hash } = window.location
      if (event.state || !new URLSearchParams(hash.slice(1)).has('preview')) return false
      link = pathname + search + hash
      window.history.back()
      return true
    })
  }, [dirty, busy, navigate])
  const compare = dirty || !!page.draft
  const publishedBy = page.publishedBy
  const catalogue = useAdminFetch(signal => Promise.all([getCategories(signal, 'no-cache'), getProductChoices(signal)]))
  // Chosen products come from the catalogue above. Asking the server on every move in
  // the list would count toward the admin request limit and could block a save.
  const automatic = sections.filter(s => s.type === 'product-row' && s.content.source !== 'chosen')
  const rows = JSON.stringify(automatic.map(s => s.type === 'product-row' && rowKey(s.content)))
  // A new object for every change, so going back to an earlier choice does not bring back its old answer.
  const request = useMemo(() => ({ rows }), [rows])
  const [failed, setFailed] = useState<typeof request>()
  const items = useAdminFetch(async signal => {
    try { return { request, ...await loadItems(automatic, signal) } }
    catch (error) {
      if (!signal.aborted) setFailed(request)
      throw error
    }
  }, [request])
  // Counts and errors belong to one request. Hide them while a new one is loading.
  const answer = items.loading || items.error || items.data?.request !== request ? null : items.data
  const retryItems = items.error && failed === request ? items.reload : undefined
  const rowItems = (row: HomeRow) => answer?.rows.get(rowKey(row))
  const otherAuthor = page.draft && page.updated && page.updated.id !== user?.id ? page.updated : null

  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (!dialog.current?.open && !preview) save.current?.click()
      }
    }
    function leave(event: BeforeUnloadEvent) { event.preventDefault() }
    document.addEventListener('keydown', keys)
    if (dirty) window.addEventListener('beforeunload', leave)
    return () => { document.removeEventListener('keydown', keys); window.removeEventListener('beforeunload', leave) }
  }, [dirty, preview])

  function change(next: HomeSection[]) {
    setSections(next); setStatus('changed'); setLive(false); setLink('')
  }
  function update(next: HomeSection) { change(sections.with(index, next)) }
  function select(next: number, field?: { name: string; slot?: Slot }) {
    setIndex(next); setDetails(true); setMedia(!!field?.slot); setSlot(field?.slot ?? 'desk')
    if (!field && status === 'required') setStatus('changed')
    requestAnimationFrame(() => focusField(document.getElementsByName(field?.name ?? `title-${locale}`)[0]))
  }
  function move(by: number) {
    const to = index + by
    const next = [...sections]
    next.splice(to, 0, ...next.splice(index, 1))
    setIndex(to); change(next)
    if (!to || to === sections.length - 1) requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.he-order button:enabled')?.focus())
  }
  function ask(action: Confirmation['action'], accept: () => void, target = document.activeElement) {
    returnFocus.current = target
    setConfirmation({ action, accept })
  }
  useEffect(() => {
    if (confirmation || adding || blocker.state === 'blocked') dialog.current?.showModal()
    // Not blocker.state: staff can cancel and leave again before a render, and it is "blocked" both times.
  }, [confirmation, adding, blocker])
  function reset(next: HomeHero) {
    if (current.type === 'hero') ask('replace', () => { update({ ...current, content: next }); setSlot('desk') })
  }
  function focusAfter(target: Element | null) {
    requestAnimationFrame(() => {
      if (dialog.current?.open) return
      if (target instanceof HTMLElement && target.isConnected && !target.matches(':disabled')) target.focus({ preventScroll: true })
      else feedback.current?.focus({ preventScroll: true })
    })
  }
  function handleError(error: unknown) {
    if (error instanceof HttpError && [401, 403].includes(error.status)) setStatus('denied')
    else if (error instanceof HttpError && error.status === 413) setStatus('tooLarge')
    else if (error instanceof HttpError && error.status === 409) { setStale(true); setStatus('conflict') }
    else setStatus(error instanceof HttpError && error.status === 422 ? 'invalid' : 'failed')
  }
  // The fieldset stays disabled until React commits the failed publication.
  useEffect(() => {
    if (status === 'product' && !busy) focusField(document.getElementsByName('destination')[0])
  }, [status, busy])
  async function persist(action: Action) {
    const active = document.activeElement
    const selection = active instanceof HTMLInputElement ? [active.selectionStart, active.selectionEnd] : null
    let restoreFocus = true
    setBusy(true); setStatus('saving')
    try {
      const result = await updatePage(action, page.revision, action === 'draft' || action === 'publish' ? sections : undefined, slug)
      const next = result.draft ?? result.published ?? defaults
      setPage(result); setSections(next); setLive(false); setLink('')
      if (action === 'restore' || action === 'discard') { setIndex(0); setMedia(false); setDetails(false); setSlot('desk') }
      setStatus(({ draft: 'saved', publish: 'live', restore: 'restored', discard: canCompare ? 'discarded' : 'blank' } as const)[action])
    } catch (error) {
      const productSection = staleProductSection(error)
      if (productSection !== undefined) {
        restoreFocus = false
        setIndex(productSection); setDetails(true); setMedia(false)
        setStatus('product'); catalogue.reload()
      } else handleError(error)
    } finally {
      setBusy(false)
      if (restoreFocus) focusAfter(active)
      if (active instanceof HTMLInputElement && selection && selection[0] !== null) {
        requestAnimationFrame(() => active.setSelectionRange(selection[0], selection[1]))
      }
    }
  }
  function submit(action: 'draft' | 'publish') {
    if (!sections.some(s => !s.hidden)) { setStatus('visible'); return }
    if (pageTooLarge(sections)) { setStatus('tooLarge'); return }
    for (const [i, section] of sections.entries()) {
      const field = missingField(section)
      if (field) { setStatus('required'); select(i, field); return }
    }
    if (action === 'publish') ask('publish', () => persist('publish'))
    else if (otherAuthor) ask('overwrite', () => persist('draft'))
    else void persist('draft')
  }
  async function createLink() {
    setBusy(true)
    try {
      const { token } = await createPagePreview(page.revision, slug)
      setLink(`${slug ? `/admin/pages/${slug}` : '/admin/homepage'}#preview=${encodeURIComponent(token)}`); setStatus('link')
    } catch (error) { handleError(error) }
    finally { setBusy(false) }
  }
  async function choose(file: File, kind: FileKind, position: Slot = slot) {
    const video = kind === 'video'
    const formats = video ? ['video/mp4', 'video/webm'] : ['image/jpeg', 'image/png', 'image/webp']
    const invalid = video ? 'videoError' : 'imageError'
    setAnnouncement(n => n + 1)
    if (!file.size) return setStatus('empty')
    if (!formats.includes(file.type)) return setStatus(invalid)
    if (file.size > (video ? 40 : 8) * 1024 * 1024) return setStatus(video ? 'bigVideo' : 'bigPhoto')
    const active = document.activeElement
    setBusy(true); setStatus('checking')
    try {
      const crop = await uploadHomepageMedia(file)
      if (!crop.poster || !hasImages(current)) return setStatus('upload')
      const alt = { ar: '', en: '' }
      if (current.type === 'hero') {
        const hero = current.content, old = hero[position]
        if (!video && old?.poster && old.video) crop.video = old.video
        if (position === 'mobile') update({ ...current, content: { ...hero, mobile: { ...crop, alt } } })
        else update({ ...current, content: { ...hero, desk: crop,
          ar: { ...hero.ar, alt: '' }, en: { ...hero.en, alt: '' },
          kind: crop.video ? 'video' : 'still', mobile: hero.mobile && { ...hero.mobile, video: crop.video ? hero.mobile.video : null },
        } })
      } else {
        const next = structuredClone(current)
        next.content[position] = { ...crop.poster, alt }
        update(next)
      }
    } catch (error) {
      const code = error instanceof HttpError ? error.status : 0
      if (code === 401 || code === 403) handleError(error)
      else setStatus(code === 413 ? 'proxy' : code === 422 ? invalid : 'upload')
    } finally { setBusy(false); focusAfter(active) }
  }
  const confirmations = {
    publish: [campaign ? i18n.t('Publish this page?') : i18n.t('Publish this homepage?'), canCompare
      ? i18n.t('Both languages will update in the shop. You can restore the previous version.') : i18n.t('Once you publish, anyone with the link can view the page in Arabic or English.'), i18n.t('Publish')],
    discard: [i18n.t('Discard draft?'), i18n.t('This removes all edits, including the saved draft.'), i18n.t('Discard')],
    replace: [i18n.t('Replace current edits?'), i18n.t('This replaces the captions and media in both languages. The shop stays unchanged until you publish.'), i18n.t('Replace')],
    reload: [i18n.t('Reload the editor?'), i18n.t('Unsaved changes will be lost.'), i18n.t('Reload')],
    leave: [i18n.t('Leave the editor?'), i18n.t('Unsaved changes will be lost.'), i18n.t('Leave')],
    remove: [i18n.t('Remove this section?'), i18n.t('This removes both languages from the draft.'), i18n.t('Remove')],
    overwrite: [i18n.t('Replace the shared draft?'), i18n.t('The published page stays the same.'), i18n.t('Replace')],
  }
  const leaving = blocker.state === 'blocked'
  const [title, explanation, verb] = confirmations[leaving ? 'leave' : confirmation?.action ?? 'publish']
  const label = messages(campaign)
  const types = { hero: i18n.t('Hero'), banner: i18n.t('Banner'), 'text-image': i18n.t('Text and image'), faq: i18n.t('FAQ'),
    'product-row': i18n.t('Product row'), reviews: i18n.t('Reviews'), library: i18n.t('Library highlights') }
  const rowProducts = (row: HomeRow) => row.source !== 'chosen' ? rowItems(row)?.products
    : catalogue.data && row.ids.flatMap(id => catalogue.data![1].filter(p => p.id === id))
  const books = answer?.books
  const empty = (s: HomeSection) => s.type === 'product-row' ? rowProducts(s.content)?.length === 0
    : s.type === 'library' ? books && !sectionBooks(s.content, books).length : s.type === 'reviews' && answer?.reviewCount === 0
  const warn = otherAuthor && i18n.t('{name} has an unpublished draft. Saving will replace it.', { name: otherAuthor[`name_${locale}`] })
  const number = (n: number) => n.toLocaleString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en')
  function remove() {
    const next = sections.filter((_, i) => i !== index)
    change(next); setIndex(Math.max(0, Math.min(index, next.length - 1))); setMedia(false); setSlot('desk'); setDetails(false)
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.he-list [aria-pressed=true], .he-list:has(.he-empty) button')?.focus())
  }
  function review(published: boolean) {
    setPreview(true); setLive(published)
    requestAnimationFrame(() => window.scrollTo(0, 0))
  }
  return <>
    {preview && <div className="he-preview-page">
      <div className="he-line">
        <button type="button" className="he-text" onClick={() => {
          setPreview(false); items.reload(); catalogue.refresh(); requestAnimationFrame(() => document.getElementById('he-preview')?.focus())
        }}><Icon name="back" />{i18n.t('Back to editor')}</button>
        {!live && page.draft && !dirty && !link && <button className="he-text" disabled={busy || stale} onClick={createLink}>{i18n.t('Create preview link')}</button>}
        {!live && link && <a className="he-text" href={link} target="_blank" rel="noopener noreferrer">{i18n.t('Open preview')}</a>}
      </div>
      <PreviewItems key={String(live)} sections={live ? page.published ?? defaults : sections} language={locale} screen={screen} select={setScreen}
        campaign={campaign ? page.search?.title : undefined} live={live} compare={compare} toggle={canCompare ? () => setLive(!live) : undefined} />
      <p role="status">{label[stale ? 'conflict' : live ? 'published' : dirty ? 'changed' : status]}</p>
    </div>}
    <div className="he-sections" hidden={preview}>
      <div className="he-line he-intro">
        <div><Link className="he-text he-pages" to={`/admin/pages?page=${slug ?? 'home'}`}><Icon name="back" />{i18n.t('All pages')}</Link>
          <h1>{campaign ? page.search?.title[locale] : i18n.t('Homepage editor')}</h1>
          {publishedBy && <p>{i18n.t('Published by {name} on {date}', {
              name: publishedBy[`name_${locale}`], date: new Date(publishedBy.at).toLocaleString(locale),
            })}</p>}
        </div>
        {canCompare && <button className="he-action" disabled={busy} onClick={() => review(true)}><Icon name="eye" />{i18n.t('View published')}</button>}
      </div>
      {warn && <div role="alert" className="he-warning"><Icon name="issue" /><span>{warn}</span>
        {!dirty && <button className="he-text" disabled={busy} onClick={() => review(false)}>{i18n.t('Review draft')}</button>}
      </div>}
      <fieldset className="he-panels" disabled={busy} data-details={details && !!current}>
        {current && <div className="he-choice he-panels-nav">
          <button aria-pressed={!details} onClick={() => { setDetails(false); requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.he-list [aria-pressed=true]')?.focus()) }}>{i18n.t('Sections')}</button>
          <button aria-pressed={details} onClick={() => select(index)}><Icon name="edit" />{types[current.type]}</button>
        </div>}
        <section className="he-list">
          <div className="he-line he-head"><h2>{i18n.t('Page sections')} <small>{number(sections.length)}</small></h2>
            <button className="he-action" disabled={sections.length >= sectionLimit} onClick={() => setAdding(true)}><Icon name="plus" />{i18n.t('Add section')}</button>
          </div>
          {!sections.length && <p className="he-empty">{label.visible}</p>}
          {sections.map((s, i) => {
            const cover = s.type === 'library' && books && sectionBooks(s.content, books)[0]?.cover
            const image = s.type === 'hero' ? (s.content.mobile ?? s.content.desk).poster?.url ?? '/g1/portrait.webp'
              : hasImages(s) ? (s.content.mobile ?? s.content.desk)?.url
                : s.type === 'product-row' ? shopImages(rowProducts(s.content)?.[0]?.images ?? null)[0] : cover ? `/imgs/${cover}` : null
            const hint = s.hidden ? i18n.t('Hidden') : empty(s) && i18n.t('Hidden while empty')
            const name = s.type === 'hero' ? s.content[locale].title : s.content.title[locale]
            return <button className="he-row" key={i} aria-pressed={i === index} onClick={() => select(i)}>
              <small>{number(i + 1)}</small><span className="he-thumb">{image ? <ShopPhoto src={image} size={160} /> : <Icon name={s.type === 'faq' ? 'tree' : s.type === 'reviews' ? 'star' : 'header'} />}</span>
              <span><strong>{name || i18n.t('Untitled')}</strong><small>{types[s.type]}{hint && <> · {hint}</>}</small></span>
              <Icon name={missingField(s) ? 'issue' : 'next'} />
            </button>
          })}
          {page.canRestore && <button type="button" className="he-text" disabled={stale}
            onClick={() => compare ? ask('replace', () => persist('restore')) : persist('restore')}>{i18n.t('Restore previous version')}</button>}
        </section>
        {current && <section className="he-details">
          <div className="he-line he-head"><h2><Icon name="edit" /> {types[current.type]}</h2>
            <div className="he-order" aria-live="polite"><bdi dir="ltr">{number(index + 1)} / {number(sections.length)}</bdi>
              <button aria-label={i18n.t('Move up')} disabled={index === 0} onClick={() => move(-1)}><Icon name="up" /></button>
              <button aria-label={i18n.t('Move down')} disabled={index === sections.length - 1} onClick={() => move(1)}><Icon name="down" /></button>
            </div>
            <button className="he-action" onClick={() => update({ ...current, hidden: !current.hidden })}><Icon name="eye" />{current.hidden ? i18n.t('Show') : i18n.t('Hide')}</button>
            <button className="he-action he-remove" onClick={() => ask('remove', remove)}><Icon name="remove" />{i18n.t('Remove')}</button>
          </div>
          {hasImages(current) && <div className="he-tabs">
            <button aria-pressed={!media} onClick={() => setMedia(false)}>{i18n.t('Text')}</button>
            <button aria-pressed={media} onClick={() => setMedia(true)}>{i18n.t('Images')}</button>
          </div>}
          <Catalogue.Provider value={catalogue}><InvalidField.Provider value={status === 'required' ? missingField(current)?.name : undefined}>
          {current.type === 'product-row' || current.type === 'reviews' || current.type === 'library' ? <>
            <Pair name="title" label={i18n.t('Title')} limit={100} value={current.content.title}
              change={title => { const next = structuredClone(current); next.content.title = title; update(next) }} />
            {current.type === 'reviews' ? <ReviewFields value={current.content} approved={answer?.reviewCount} retry={retryItems} change={content => update({ ...current, content })} />
              : current.type === 'library' ? <BookFields value={current.content} books={books} retry={retryItems} change={content => update({ ...current, content })} />
              : <RowFields key={index} value={current.content} items={rowItems(current.content)} retry={retryItems} change={content => update({ ...current, content })} />}
          </> : !media || current.type === 'faq' ? <CampaignCopy section={current} change={update} />
            : current.type === 'hero' ? <CampaignMedia hero={current.content} change={content => update({ ...current, content })}
              slot={slot} select={next => { setSlot(next); setScreen(next) }} reset={reset} choose={choose} photoOnly={campaign} />
              : <SectionImages section={current} change={update} choose={(file, slot) => choose(file, 'poster', slot)} />}
          </InvalidField.Provider></Catalogue.Provider>
        </section>}
      </fieldset>
    <div className="he-publish" ref={measurePublishBar}>
      <div className="he-status">
        <div role="status" tabIndex={-1} ref={feedback} aria-live="polite"><span key={announcement}>{label[stale ? 'conflict' : status]}</span></div>
        {stale && <button type="button" className="he-text" onClick={() => ask('reload', reload)}>{i18n.t('Reload')}</button>}
        <button type="button" className="he-text" disabled={busy || stale || !compare} onClick={() => ask('discard', () => persist('discard'))}>{i18n.t('Discard')}</button>
      </div>
      <div className="he-buttons">
        <button type="button" className="he-action" id="he-preview" disabled={busy || !sections.some(s => !s.hidden)} onClick={() => review(!compare)}><Icon name="eye" />{i18n.t('Preview')}</button>
        <button type="button" className="he-outline" ref={save} disabled={busy || stale || !dirty} onClick={() => submit('draft')}><Icon name="save" />{i18n.t('Save draft')}</button>
        <button type="button" className="he-primary" disabled={busy || stale || !compare} onClick={() => submit('publish')}>{i18n.t('Publish')}</button>
      </div>
    </div>
    </div>
    <dialog ref={dialog} aria-modal={confirmation || adding || leaving ? true : undefined} aria-labelledby="he-question" aria-describedby={adding ? undefined : 'he-explanation'} onClose={() => {
      if (confirmation?.action === 'replace') focusAfter(returnFocus.current)
      if (blocker.state === 'blocked') blocker.reset()
      setConfirmation(undefined); setAdding(false)
    }}>
      {adding && !leaving ? <>
        <div className="he-line"><h2 id="he-question">{i18n.t('Add section')}</h2><button aria-label={i18n.t('Close')} onClick={() => dialog.current?.close()}><Icon name="close" /></button></div>
        {(['hero', 'banner', 'text-image', 'product-row', 'reviews', 'library', 'faq'] as const).map(type => <button className="he-type" key={type} onClick={() => {
          dialog.current?.close(); change([...sections, newSection(type)]); select(sections.length)
        }}>{types[type]}<Icon name="plus" /></button>)}
      </> : <>
      <h2 id="he-question">{title}</h2><p id="he-explanation">{explanation}</p>
      {warn && !leaving && <p>{warn}</p>}
      <div className="he-buttons">
        <button type="button" className="he-text" onClick={() => dialog.current?.close()}>{i18n.t('Cancel')}</button>
        <button type="button" className="he-primary" disabled={busy} onClick={() => {
          dialog.current?.close(); if (blocker.state === 'blocked') blocker.proceed(); else confirmation?.accept()
        }}>{verb}</button>
      </div>
      </>}
    </dialog>
  </>
}
