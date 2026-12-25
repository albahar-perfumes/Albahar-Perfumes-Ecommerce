import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate, useSearchParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useLocale } from '../../contexts/LocaleContext'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { HttpError } from '../../lib/api/core'
import { createPage, getPageEditor, getPages, savePageSearch, unpublishPage, updatePage, type PageSearch, type PageSummary } from '../../lib/api/homepage'
import { Pair } from './homepage/CampaignCopy'
import { EditorBar } from './homepage/EditorBar'
import { InvalidField, isBlank } from './homepage/sections'
import { Icon } from './menu/MenuParts'
import './homepage/editor.css'
import './homepage/sections.css'
import './homepage/pages.css'

type Notice = { text: string; failed?: boolean; stale?: boolean }
const emptySearch: PageSearch = { title: { ar: '', en: '' }, description: { ar: '', en: '' } }
const slugFormat = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const same = (a: PageSearch, b: PageSearch) => JSON.stringify(a) === JSON.stringify(b)
const blankTitle = ({ title }: PageSearch) => isBlank(title.ar) ? 'title-ar' : isBlank(title.en) ? 'title-en' : undefined
const publicPath = ({ slug, kind }: Pick<PageSummary, 'slug' | 'kind'>) => kind === 'home' ? '/' : `/p/${slug}`
const without = (drafts: Record<string, PageSearch>, slug: string) => Object.fromEntries(Object.entries(drafts).filter(([key]) => key !== slug))
function focusField(name: string) { document.getElementsByName(name)[0]?.focus() }

/** The page list with one change at a time. Every change returns the saved page. */
function usePages() {
  const { i18n } = useLingui()
  const { data, loading, error, reload } = useAdminFetch(getPages)
  const [saved, setSaved] = useState<PageSummary[]>()
  const [busy, setBusy] = useState(false)
  const [notice, say] = useState<Notice>()

  // A lost response does not mean the change failed, so show what the server has.
  async function readBack() {
    try { setSaved(await getPages()); return true }
    catch { return false }
  }
  function warnStale() { say({ failed: true, stale: true, text: i18n.t('This list may be out of date. Reload it before editing.') }) }

  async function run(write: () => Promise<PageSummary>, done: string, invalid: string) {
    if (busy) return
    setBusy(true); say(undefined)
    try {
      const page = await write()
      setSaved(current => {
        const list = current ?? data ?? []
        // The server lists the homepage first, then the newest pages.
        return list.some(p => p.slug === page.slug) ? list.map(p => p.slug === page.slug ? page : p) : [...list.slice(0, 1), page, ...list.slice(1)]
      })
      say({ text: done })
      return page
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 0
      if (status === 401 || status === 403) say({ failed: true, text: i18n.t('You do not have access to this page. Ask the owner for permission.') })
      else if (!await readBack()) warnStale()
      else say({ failed: true, text: status === 422 ? invalid
        : status === 409 ? i18n.t('The page list has changed. Review it before trying again.')
        : i18n.t('Could not confirm the change. Check the list before trying again.') })
    } finally { setBusy(false) }
  }
  async function refresh() {
    if (busy) return
    setBusy(true)
    if (await readBack()) say({ text: i18n.t('The list is up to date.') })
    else warnStale()
    setBusy(false)
  }
  return { pages: saved ?? data, loading, error, reload, busy, notice, say, run, refresh }
}

export default function AdminPages() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { pages, loading, error, reload, busy, notice, say, run, refresh } = usePages()
  // Keep unsaved text when staff look at another page.
  const [drafts, setDrafts] = useState<Record<string, PageSearch>>({})
  const [created, setCreated] = useState({ slug: '', search: emptySearch })
  const heading = useRef<HTMLHeadingElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)

  const creating = params.has('create')
  const selected = pages?.find(page => page.slug === params.get('page'))
  // Phones show either the list or one page. Wider screens show both.
  const open = creating || !!selected
  const shown = selected ?? pages?.[0]
  const name = (page: PageSummary) => page.kind === 'home' ? i18n.t('Homepage') : page.search?.title[locale]
  const dirty = Object.keys(drafts).length > 0 || !!created.slug || !same(created.search, emptySearch)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  useEffect(() => { if (blocker.state === 'blocked') dialog.current?.showModal() }, [blocker.state])

  const view = creating ? 'create' : selected ? `page-${selected.slug}` : ''
  const last = useRef<string>(undefined)
  const loaded = !!pages
  useEffect(() => {
    if (!loaded) return
    const before = last.current
    last.current = view
    if (before === undefined || before === view) return
    if (creating) focusField('slug')
    else if (!view) document.getElementById(before)?.focus()
    // The list stays in place on wider screens, so keep focus on the chosen row.
    else if (before === 'create' || window.matchMedia('(max-width: 810px)').matches) heading.current?.focus()
  }, [loaded, view, creating])
  // A message belongs to the page it was about.
  const [noticeView, setNoticeView] = useState(view)
  if (noticeView !== view) {
    setNoticeView(view)
    if (noticeView !== 'create' || notice?.failed) say(undefined)
  }

  function edit(page: PageSummary, search: PageSearch) {
    setDrafts(current => same(search, page.search ?? emptySearch) ? without(current, page.slug) : { ...current, [page.slug]: search })
  }

  return <div className="he-page">
    <title>{i18n.t('Pages')}</title>
    <meta name="robots" content="noindex,nofollow,noarchive" />
    <div className="he-editor">
      <EditorBar />
      {loading && !pages ? <div className="he-loading" role="status" aria-label={i18n.t('Loading...')} />
        : !pages || !shown ? <div className="p-6"><p role="alert">{error && i18n.t('Could not load the pages.')}</p>
          <button type="button" className="he-text" onClick={reload}>{i18n.t('Retry')}</button></div>
        : <div className="cp-main">
          <div className="cp-head" data-open={open}>
            <h1>{i18n.t('Pages')}</h1>
            <Link id="create" className="he-primary" to="?create" aria-current={creating ? 'page' : undefined}><Icon name="plus" />{i18n.t('Create campaign page')}</Link>
          </div>
          <div className="cp-grid" data-open={open}>
            <nav className="cp-list" aria-label={i18n.t('All pages')}>{pages.map(page => <Link key={page.slug} id={`page-${page.slug}`} className="he-row"
              to={`?page=${page.slug}`} aria-current={!creating && page === shown ? 'page' : undefined}>
              <span className="he-thumb">{page.image ? <img src={page.image} alt="" /> : <Icon name="header" />}</span>
              <span><strong>{name(page)}</strong><PageState live={page.live} /></span><Icon name="next" />
            </Link>)}</nav>
            <section className="cp-record" aria-labelledby="cp-title">
              <Link className="he-text cp-back" to="/admin/pages"><Icon name="back" />{i18n.t('All pages')}</Link>
              {creating ? <CreateForm heading={heading} value={created} change={setCreated} pages={pages} busy={busy} cancel={() => {
                setCreated({ slug: '', search: emptySearch }); void navigate('/admin/pages')
              }} submit={async () => {
                const page = await run(() => createPage(created.slug, created.search), i18n.t('Page created. Select Edit sections to add content before publishing.'), i18n.t('Check the page link and both search titles.'))
                if (!page) return
                setCreated({ slug: '', search: emptySearch })
                void navigate(`?page=${page.slug}`, { replace: true })
              }} /> : <PageRecord key={shown.slug} heading={heading} page={shown} title={name(shown)} busy={busy} say={say}
                search={drafts[shown.slug] ?? shown.search ?? emptySearch} dirty={shown.slug in drafts} edit={search => edit(shown, search)}
                publish={() => run(async () => {
                  const { revision, draft } = await getPageEditor(shown.slug)
                  if (revision !== shown.revision || !draft) throw new HttpError(409, 'Page has changed')
                  return updatePage('publish', revision, draft, shown.slug)
                }, i18n.t('Page published in both languages.'), i18n.t('Could not publish this page. Select Edit sections and check each section.'))}
                unpublish={() => run(() => unpublishPage(shown), i18n.t('Page unpublished. The link now shows "Page Not Found".'), i18n.t('This page is already unpublished.'))}
                save={async () => {
                  const search = drafts[shown.slug]
                  if (!search) return say({ text: i18n.t('No unsaved changes') })
                  // Keep anything typed while the save was running.
                  if (await run(() => savePageSearch(shown, search), i18n.t('Search text saved.'), i18n.t('Check the search title in both languages and any descriptions you entered.'))) {
                    setDrafts(current => current[shown.slug] === search ? without(current, shown.slug) : current)
                  }
                }} />}
              <div className="cp-notice" data-failed={notice?.failed} role={notice?.failed ? 'alert' : 'status'}>{notice?.text}
                {notice?.stale && <button type="button" className="he-text" aria-disabled={busy || undefined} onClick={refresh}>{i18n.t('Retry')}</button>}
              </div>
            </section>
          </div>
        </div>}
      <dialog ref={dialog} aria-labelledby="cp-leave" aria-describedby="cp-lost" onClose={() => { if (blocker.state === 'blocked') blocker.reset() }}>
        <h2 id="cp-leave">{i18n.t('Leave the editor?')}</h2><p id="cp-lost">{i18n.t('Unsaved changes will be lost.')}</p>
        <div className="he-buttons">
          <button type="button" className="he-text" onClick={() => dialog.current?.close()}>{i18n.t('Cancel')}</button>
          <button type="button" className="he-primary" onClick={() => { if (blocker.state === 'blocked') blocker.proceed() }}>{i18n.t('Leave')}</button>
        </div>
      </dialog>
    </div>
  </div>
}

function PageState({ live }: Pick<PageSummary, 'live'>) {
  const { i18n } = useLingui()
  return <span className="cp-state" data-live={live}>{live ? i18n.t({ id: 'page.published', message: 'Published' }) : i18n.t({ id: 'page.unpublished', message: 'Not published' })}</span>
}

function CreateForm({ heading, value: { slug, search }, change, pages, busy, submit, cancel }: {
  heading: React.Ref<HTMLHeadingElement>; value: { slug: string; search: PageSearch }; change: (value: { slug: string; search: PageSearch }) => void
  pages: PageSummary[]; busy: boolean; submit: () => void; cancel: () => void
}) {
  const { i18n } = useLingui()
  const [checked, setChecked] = useState(false)
  const taken = pages.some(page => page.slug === slug)
  const badLink = taken || (slug ? !slugFormat.test(slug) : checked)
  const missing = blankTitle(search)
  return <form noValidate onSubmit={event => {
    event.preventDefault()
    if (busy) return
    setChecked(true)
    if (!slug || badLink) focusField('slug')
    else if (missing) focusField(missing)
    else submit()
  }}>
    <h2 id="cp-title" className="cp-title" ref={heading} tabIndex={-1}>{i18n.t('Create campaign page')}</h2>
    <p className="cp-hint">{i18n.t('The page stays hidden from shoppers until you publish it.')}</p>
    <label className="he-copy" htmlFor="slug">{i18n.t('Page link')}</label>
    <div className="cp-address" dir="ltr"><span>{window.location.host}/p/</span>
      <input id="slug" name="slug" value={slug} maxLength={60} autoComplete="off" autoCapitalize="none" spellCheck={false} required
        aria-invalid={badLink || undefined} aria-describedby="slug-hint" onChange={e => change({ slug: e.target.value.trim(), search })} />
    </div>
    <p className="cp-hint" id="slug-hint" data-failed={badLink} aria-live="polite">{taken ? i18n.t('Another page uses this link. Choose a different one.')
      : slug && badLink ? i18n.t('Use lowercase English letters and numbers. Separate words with one hyphen, as in national-day.')
        : slug ? i18n.t('This link is available. You cannot change it after you create the page.')
          : i18n.t('Use lowercase English letters and numbers. You can separate words with a hyphen. You cannot change the link after you create the page.')}</p>
    <InvalidField.Provider value={checked ? missing : undefined}>
      <Pair name="title" label={i18n.t('Search title')} limit={60} counter value={search.title} change={title => change({ slug, search: { ...search, title } })} />
    </InvalidField.Provider>
    {checked && missing && !badLink && <p className="cp-hint" data-failed role="alert">{i18n.t('Complete the marked field.')}</p>}
    <div className="cp-line cp-rule">
      <button className="he-primary" aria-disabled={busy || undefined}>{i18n.t('Create page')}</button>
      <button type="button" className="he-text" onClick={cancel}>{i18n.t('Cancel')}</button>
    </div>
  </form>
}

function PageRecord({ heading, page, title, search, dirty, busy, edit, save, publish, unpublish, say }: {
  heading: React.RefObject<HTMLHeadingElement | null>; page: PageSummary; title?: string; search: PageSearch; dirty: boolean; busy: boolean
  edit: (search: PageSearch) => void; save: () => void; publish: () => Promise<unknown>; unpublish: () => Promise<unknown>; say: (notice: Notice) => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const [asking, setAsking] = useState(false)
  const [checked, setChecked] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const change = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (asking) cancel.current?.focus() }, [asking])
  const home = page.kind === 'home'
  const { live, publishedBy } = page
  const missing = blankTitle(search)
  const languages = locale === 'ar' ? ['ar', 'en'] as const : ['en', 'ar'] as const
  const previews = languages.filter(lang => !isBlank(search.title[lang]))
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.origin + publicPath(page))
      say({ text: i18n.t('Link copied!') })
    } catch { say({ failed: true, text: i18n.t('Could not copy the link. Select the link and copy it manually.') }) }
  }
  return <>
    <div className="cp-line"><h2 id="cp-title" className="cp-title" ref={heading} tabIndex={-1}>{title}</h2><PageState live={live} /></div>
    <div className="cp-line"><bdi dir="ltr" className="cp-link">{window.location.host}{home ? '' : publicPath(page)}</bdi>
      <button type="button" className="he-text" onClick={copy}>{i18n.t('Copy link')}</button></div>
    {publishedBy && <p className="cp-hint">{i18n.t('Published by {name} on {date}', { name: publishedBy[`name_${locale}`],
      date: new Date(publishedBy.at).toLocaleDateString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Kuwait' }) })}</p>}
    {!live && <p className="cp-hint">{page.updated ? i18n.t('The link shows "Page Not Found" until you publish the page.') : i18n.t('Add at least one section before you publish this page.')}</p>}
    <div className="cp-line cp-actions">
      <Link className="he-outline" to={home ? '/admin/homepage' : `/admin/pages/${page.slug}`}>{i18n.t('Edit sections')}</Link>
      {!home && !asking && (live ? <button type="button" ref={change} className="he-text cp-danger" onClick={() => setAsking(true)}>{i18n.t('Unpublish')}</button>
        : page.updated && <button type="button" ref={change} className="he-text" aria-disabled={busy || undefined} onClick={async () => { await publish(); change.current?.focus() }}>{i18n.t('Publish')}</button>)}
    </div>
    {asking && <div className="cp-ask" role="group" aria-labelledby="cp-ask">
      <h3 id="cp-ask">{i18n.t('Unpublish "{title}"?', { title })}</h3>
      <p>{i18n.t('Shoppers who open the link will see "Page Not Found" with links back to the shop. All sections stay in the draft. You can publish the page again.')}</p>
      <div className="cp-line">
        <button type="button" className="he-primary" aria-disabled={busy || undefined} onClick={async () => {
          if (busy) return
          await unpublish()
          setAsking(false)
          heading.current?.focus()
        }}>{i18n.t('Unpublish')}</button>
        <button type="button" className="he-text" ref={cancel} onClick={() => { setAsking(false); requestAnimationFrame(() => change.current?.focus()) }}>{i18n.t('Cancel')}</button>
      </div>
    </div>}
    <form className="cp-rule" noValidate onSubmit={event => {
      event.preventDefault()
      setChecked(true)
      if (missing) focusField(missing)
      else save()
    }}>
      <h3>{i18n.t('Search results')}</h3>
      {home && !page.search && <p className="cp-hint">{i18n.t('The homepage uses the standard title and description until you save your own.')}</p>}
      <InvalidField.Provider value={checked ? missing : undefined}>
        <Pair name="title" label={i18n.t('Search title')} limit={60} counter value={search.title} change={title => edit({ ...search, title })} />
        <Pair name="description" label={i18n.t('Search description (optional)')} limit={160} counter multiline optional value={search.description} change={description => edit({ ...search, description })} />
      </InvalidField.Provider>
      {checked && missing && <p className="cp-hint" data-failed role="alert">{i18n.t('Complete the marked field.')}</p>}
      <p className="cp-hint">{home ? i18n.t('Saving updates the homepage title and description immediately. You do not need to select Publish.')
        : i18n.t('If the page is published, saving updates its title and description immediately. You do not need to select Publish.')}</p>
      <div className="cp-line cp-actions">
        <button className="he-primary" aria-disabled={busy || undefined}>{i18n.t('Save')}</button>
        <span className="cp-hint">{dirty ? i18n.t('Unsaved changes') : i18n.t('No unsaved changes')}</span>
      </div>
    </form>
    {previews.length > 0 && <div className="cp-previews">
      <h3>{i18n.t('Preview')}</h3>
      {previews.map(lang => <div key={lang} className="cp-found" lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <p><bdi dir="ltr">{window.location.host}{home ? '' : publicPath(page)}</bdi></p><strong>{search.title[lang]}</strong><p>{search.description[lang]}</p>
      </div>)}
      <p className="cp-hint">{i18n.t('Search engines may show different text.')}</p>
    </div>}
  </>
}
