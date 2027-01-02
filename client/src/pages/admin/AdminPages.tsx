import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate, useSearchParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useLocale } from '../../contexts/LocaleContext'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { HttpError } from '../../lib/api/core'
import { createPage, getPageEditor, getPages, savePageSearch, staleProductSection, unpublishPage, updatePage, type PageSearch, type PageSummary } from '../../lib/api/homepage'
import { getPolicies } from '../../lib/api/policies'
import { policyTitles, type PolicyEditor } from '../../../../server/lib/policies'
import { Pair } from './homepage/CampaignCopy'
import { EditorBar } from './homepage/EditorBar'
import { InvalidField, isBlank } from './homepage/sections'
import { Icon } from './menu/MenuParts'
import { PageState } from './PageState'
import './homepage/editor.css'
import './homepage/sections.css'
import './homepage/pages.css'
import './policyEditor.css'

/** A message about the page that was open when its action started. It is translated when shown, so it follows the language. */
type Notice = { view: string; about?: Pick<PageSummary, 'kind' | 'search'>; text: () => string; failed?: boolean; stale?: boolean }
/**
 * Unsaved search text and the saved text it started from. `sent` is a save the server has not confirmed yet.
 * `base` is null if someone else may have changed the page while that save was unclear.
 */
type Draft = { search: PageSearch; base: PageSearch | null; sent?: { search: PageSearch; revision: number } }
const emptySearch: PageSearch = { title: { ar: '', en: '' }, description: { ar: '', en: '' } }
const slugFormat = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const same = (a: PageSearch, b: PageSearch) => JSON.stringify(a) === JSON.stringify(b)
const blankTitle = ({ title }: PageSearch) => isBlank(title.ar) ? 'title-ar' : isBlank(title.en) ? 'title-en' : undefined
const publicPath = ({ slug, kind }: Pick<PageSummary, 'slug' | 'kind'>) => kind === 'home' ? '/' : `/p/${slug}`
const savedSearch = (page: PageSummary) => page.search ?? emptySearch
/** Compares unsaved text with what the server has now. */
function draftState(page: PageSummary, draft?: Draft) {
  const saved = savedSearch(page)
  if (!draft) return { search: saved, dirty: false, conflict: false }
  const { search, base, sent } = draft
  // Until the server answers, even a return to the earlier text is an edit.
  if (sent) return { search, dirty: true, conflict: false }
  if (base && same(search, base)) return { search: saved, dirty: false, conflict: false }
  const dirty = !same(search, saved)
  return { search, dirty, conflict: dirty && !(base && same(saved, base)) }
}
/** Works out from the server's current page what happened to an unconfirmed save. */
function settle(page: PageSummary, { search, base, sent }: Draft): Draft {
  if (!sent) return { search, base }
  if (same(savedSearch(page), sent.search)) return { search, base: sent.search }
  return { search, base: page.revision === sent.revision ? base : null }
}
function focusField(name: string) { document.getElementsByName(name)[0]?.focus() }

/** The page list with one change at a time. Every change returns the saved page. */
function usePages() {
  const { i18n } = useLingui()
  const { data, loading, error, reload } = useAdminFetch(getPages)
  const [saved, setSaved] = useState<PageSummary[]>()
  // Holds the view that started the running change.
  const [busy, setBusy] = useState<string>()
  const [notice, say] = useState<Notice>()
  // Keep unsaved text when staff look at another page.
  const [drafts, setDrafts] = useState(new Map<string, Draft>())

  function receive(list: PageSummary[]) {
    setSaved(list)
    setDrafts(drafts => new Map([...drafts].map(([slug, draft]) => {
      const page = list.find(p => p.slug === slug)
      return [slug, page ? settle(page, draft) : draft]
    })))
  }

  // A lost response does not mean the change failed, so show what the server has.
  async function readBack() {
    try { receive(await getPages()); return true }
    catch { return false }
  }
  function warnStale(view: string) { say({ view, failed: true, stale: true, text: () => i18n.t('This list may be out of date. Reload it before editing.') }) }

  async function run({ view, about }: Pick<Notice, 'view' | 'about'>, write: () => Promise<PageSummary>, invalid: () => string, done?: () => string) {
    if (busy !== undefined) return
    setBusy(view); say(undefined)
    try {
      const page = await write()
      const list = saved ?? data ?? []
      // The server lists the homepage first, then the newest pages.
      receive(list.some(p => p.slug === page.slug) ? list.map(p => p.slug === page.slug ? page : p) : [...list.slice(0, 1), page, ...list.slice(1)])
      if (done) say({ view, about, text: done })
      return page
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 0
      if (status === 401 || status === 403) say({ view, about, failed: true, text: () => i18n.t('You do not have access to this page. Ask the owner for permission.') })
      else if (staleProductSection(e) !== undefined) say({ view, about, failed: true, text: () => i18n.t("We couldn't confirm the selected product. Open Edit sections and choose the button destination again.") })
      else if (!await readBack()) warnStale(view)
      else say({ view, about, failed: true, text: status === 422 ? invalid : () => status === 409
        ? i18n.t('The page list has changed. Review it before trying again.')
        : i18n.t('Could not confirm the change. Check the list before trying again.') })
    } finally { setBusy(undefined) }
  }
  async function refresh(view: string) {
    if (busy !== undefined) return
    setBusy(view)
    if (await readBack()) say({ view, text: () => i18n.t('The list is up to date.') })
    else warnStale(view)
    setBusy(undefined)
  }
  return { pages: saved ?? data, loading, error, reload, busy, notice, say, run, refresh, drafts, setDrafts }
}

export default function AdminPages() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { pages, loading, error, reload, busy, notice, say, run, refresh, drafts, setDrafts } = usePages()
  const policies = useAdminFetch(getPolicies)
  const [created, setCreated] = useState({ slug: '', search: emptySearch })
  const heading = useRef<HTMLHeadingElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)

  const creating = params.has('create')
  const selected = pages?.find(page => page.slug === params.get('page'))
  const policy = !creating && !selected ? policies.data?.find(policy => policy.slug === params.get('policy')) : undefined
  // Phones show either the list or one page. Wider screens show both.
  const open = creating || !!selected || !!policy
  const shown = selected ?? pages?.[0]
  const name = (page: Pick<PageSummary, 'kind' | 'search'>) => page.kind === 'home' ? i18n.t('Homepage') : page.search?.title[locale]
  const dirty = !!pages?.some(page => draftState(page, drafts.get(page.slug)).dirty) || !!created.slug || !same(created.search, emptySearch)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  useEffect(() => { if (blocker.state === 'blocked') dialog.current?.showModal() }, [blocker.state])

  const view = creating ? 'create' : selected ? `page-${selected.slug}` : policy ? `policy-${policy.slug}` : ''
  const last = useRef<string>(undefined)
  // An answer can arrive after staff open another page or leave this screen.
  const current = useRef<string>(undefined)
  useEffect(() => {
    current.current = view
    return () => { current.current = undefined }
  }, [view])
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
  // A message goes away with its page. One that arrives later names the page it is about.
  const [noticeView, setNoticeView] = useState(view)
  if (noticeView !== view) {
    setNoticeView(view)
    if (notice && !notice.stale && notice.view !== view) say(undefined)
  }

  function change(slug: string, next: (draft?: Draft) => Draft | undefined) {
    setDrafts(drafts => {
      const copy = new Map(drafts), draft = next(drafts.get(slug))
      if (draft) copy.set(slug, draft)
      else copy.delete(slug)
      return copy
    })
  }
  async function saveSearch(page: PageSummary) {
    const draft = drafts.get(page.slug), { search, dirty, conflict } = draftState(page, draft)
    if (busy !== undefined || conflict) return
    if (!dirty) return say({ view, text: () => i18n.t('No unsaved changes') })
    change(page.slug, current => current && { ...current, sent: { search, revision: page.revision } })
    await run({ view, about: page }, () => savePageSearch(page, search).catch((error: unknown) => {
      // The server refused this save, so only an earlier one can still be unclear.
      if (error instanceof HttpError && error.status < 500) change(page.slug, current => current && { ...current, sent: draft?.sent })
      throw error
    }), () => i18n.t('Check the search title in both languages and any descriptions you entered.'), () => i18n.t('Search text saved.'))
  }
  async function create() {
    const { slug, search } = created, about = { kind: 'campaign', search } as const
    const page = await run({ view: 'create', about }, () => createPage(slug, search), () => i18n.t('Check the page link and both search titles.'))
    // The fields were disabled, so the one in use lost its focus.
    if (!page) return void requestAnimationFrame(() => { if (document.activeElement === document.body) focusField('slug') })
    setCreated({ slug: '', search: emptySearch })
    const here = current.current === 'create'
    say({ view: `page-${slug}`, about, text: () => i18n.t('Page created. Select Edit sections to add content before publishing.') })
    if (here) void navigate(`?page=${slug}`, { replace: true })
  }

  // The warning beside the fields already explains a conflict on this page.
  const conflict = !creating && !policy && !!shown && draftState(shown, drafts.get(shown.slug)).conflict
  const message = conflict && notice?.failed && !notice.stale && notice.view === view ? undefined : notice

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
            <nav className="cp-list" aria-label={i18n.t('All pages')}><h2>{i18n.t('Homepage and campaigns')}</h2>{pages.map(page => <Link key={page.slug} id={`page-${page.slug}`} className="he-row"
              to={`?page=${page.slug}`} aria-current={!creating && !policy && page === shown ? 'page' : undefined}>
              <span className="he-thumb">{page.image ? <img src={page.image} alt="" /> : <Icon name="header" />}</span>
              <span><strong>{name(page)}</strong><PageState live={page.live} /></span><Icon name="next" />
            </Link>)}
              <h2>{i18n.t('Policy pages')}</h2>
              {policies.data ? policies.data.map(({ slug, published }) => <Link key={slug} id={`policy-${slug}`} className="he-row"
                to={`?policy=${slug}`} aria-current={policy?.slug === slug ? 'page' : undefined}>
                <span className="he-thumb"><Icon name="footer" /></span>
                <span><strong>{policyTitles[slug][locale]}</strong><PageState live={!!published} /></span><Icon name="next" />
              </Link>) : policies.error ? <p role="alert">{i18n.t('Could not load the pages.')} <button type="button" className="he-text" onClick={policies.reload}>{i18n.t('Retry')}</button></p>
                : <p role="status" className="cp-hint">{i18n.t('Loading...')}</p>}
            </nav>
            <section className="cp-record" aria-labelledby="cp-title">
              <Link className="he-text cp-back" to="/admin/pages"><Icon name="back" />{i18n.t('All pages')}</Link>
              {creating ? <CreateForm heading={heading} value={created} change={setCreated} pages={pages} busy={busy !== undefined} sending={busy === 'create'}
                submit={create} cancel={() => { setCreated({ slug: '', search: emptySearch }); void navigate('/admin/pages') }} />
                : policy ? <PolicyRecord heading={heading} policy={policy} />
                : <PageRecord key={shown.slug} heading={heading} page={shown} title={name(shown)} busy={busy !== undefined}
                  {...draftState(shown, drafts.get(shown.slug))} say={next => say({ ...next, view, about: shown })}
                  edit={search => change(shown.slug, draft => ({ ...draft, search, base: draft && draftState(shown, draft).dirty ? draft.base : savedSearch(shown) }))}
                  save={() => saveSearch(shown)} reset={() => change(shown.slug, () => undefined)}
                  publish={() => run({ view, about: shown }, async () => {
                    const { revision, draft } = await getPageEditor(shown.slug)
                    if (revision !== shown.revision || !draft) throw new HttpError(409, 'Page has changed')
                    return updatePage('publish', revision, draft, shown.slug)
                  }, () => i18n.t('Could not publish this page. Select Edit sections and check each section.'), () => i18n.t('Page published in both languages.'))}
                  unpublish={() => run({ view, about: shown }, () => unpublishPage(shown), () => i18n.t('This page is already unpublished.'), () => i18n.t('Page unpublished. The link now shows "Page Not Found".'))} />}
            </section>
          </div>
          <div className="cp-notice" data-failed={message?.failed} role={message?.failed ? 'alert' : 'status'}>
            {message && <span>{message.about && message.view !== view && <><bdi>{name(message.about)}</bdi>: </>}{message.text()}</span>}
            {message?.stale && <button type="button" className="he-text" aria-disabled={busy !== undefined || undefined} onClick={() => refresh(view)}>{i18n.t('Retry')}</button>}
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

function PublishedBy({ by }: { by: PageSummary['publishedBy'] }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  return by && <p className="cp-hint">{i18n.t('Published by {name} on {date}', { name: by[`name_${locale}`],
    date: new Date(by.at).toLocaleDateString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Kuwait' }) })}</p>
}

function PolicyRecord({ heading, policy: { slug, draft, published, publishedBy } }: { heading: React.Ref<HTMLHeadingElement>; policy: PolicyEditor }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const live = !!published
  return <>
    <div className="cp-line"><h2 id="cp-title" className="cp-title" ref={heading} tabIndex={-1}>{policyTitles[slug][locale]}</h2><PageState live={live} /></div>
    <bdi dir="ltr" className="cp-link">{window.location.host}/{slug}</bdi>
    <PublishedBy by={publishedBy} />
    {live && draft && <p className="cp-hint">{i18n.t('Unpublished changes')}</p>}
    {!live && <p className="cp-hint">{slug === 'terms' ? i18n.t('Customers see the current terms until you publish this page.')
      : slug === 'privacy' ? i18n.t('Customers see the current privacy policy until you publish this page.') : i18n.t('The link shows "Page Not Found" until you publish the page.')}</p>}
    <div className="cp-line cp-actions">
      <Link className="he-outline" to={`/admin/policies/${slug}`}>{i18n.t('Edit text')}</Link>
      {(live || slug === 'terms' || slug === 'privacy') && <a className="he-text" href={`/${slug}`} target="_blank" rel="noopener">{i18n.t('View page')}</a>}
    </div>
  </>
}

function CreateForm({ heading, value: { slug, search }, change, pages, busy, sending, submit, cancel }: {
  heading: React.Ref<HTMLHeadingElement>; value: { slug: string; search: PageSearch }; change: (value: { slug: string; search: PageSearch }) => void
  pages: PageSummary[]; busy: boolean; sending: boolean; submit: () => void; cancel: () => void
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
    <fieldset disabled={sending}>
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
    </fieldset>
    {checked && missing && !badLink && <p className="cp-hint" data-failed role="alert">{i18n.t('Complete the marked field.')}</p>}
    <div className="cp-line cp-rule">
      <button className="he-primary" aria-disabled={busy || undefined}>{i18n.t('Create page')}</button>
      <button type="button" className="he-text" aria-disabled={sending || undefined} onClick={() => { if (!sending) cancel() }}>{i18n.t('Cancel')}</button>
    </div>
  </form>
}

function PageRecord({ heading, page, title, search, dirty, conflict, busy, edit, save, reset, publish, unpublish, say }: {
  heading: React.RefObject<HTMLHeadingElement | null>; page: PageSummary; title?: string; search: PageSearch; dirty: boolean; conflict: boolean; busy: boolean
  edit: (search: PageSearch) => void; save: () => void; reset: () => void; publish: () => void; unpublish: () => Promise<unknown>; say: (notice: Pick<Notice, 'text' | 'failed'>) => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const [asking, setAsking] = useState(false)
  const [checked, setChecked] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const change = useRef<HTMLButtonElement>(null)
  const question = useRef<HTMLDivElement>(null)
  const latest = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (asking) cancel.current?.focus() }, [asking])
  const home = page.kind === 'home'
  const { live, publishedBy } = page
  const missing = blankTitle(search)
  const languages = locale === 'ar' ? ['ar', 'en'] as const : ['en', 'ar'] as const
  const previews = languages.filter(lang => !isBlank(search.title[lang]))
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.origin + publicPath(page))
      say({ text: () => i18n.t('Link copied!') })
    } catch { say({ failed: true, text: () => i18n.t('Could not copy the link. Select the link and copy it manually.') }) }
  }
  return <>
    <div className="cp-line"><h2 id="cp-title" className="cp-title" ref={heading} tabIndex={-1}>{title}</h2><PageState live={live} /></div>
    <div className="cp-line"><bdi dir="ltr" className="cp-link">{window.location.host}{home ? '' : publicPath(page)}</bdi>
      <button type="button" className="he-text" onClick={copy}>{i18n.t('Copy link')}</button></div>
    <PublishedBy by={publishedBy} />
    {!live && <p className="cp-hint">{page.updated ? i18n.t('The link shows "Page Not Found" until you publish the page.') : i18n.t('Add at least one section before you publish this page.')}</p>}
    <div className="cp-line cp-actions">
      <Link className="he-outline" to={home ? '/admin/homepage' : `/admin/pages/${page.slug}`}>{i18n.t('Edit sections')}</Link>
      {!home && !asking && (live ? <button type="button" ref={change} className="he-text cp-danger" onClick={() => setAsking(true)}>{i18n.t('Unpublish')}</button>
        : page.updated && <button type="button" ref={change} className="he-text" aria-disabled={busy || undefined} onClick={publish}>{i18n.t('Publish')}</button>)}
    </div>
    {asking && <div ref={question} className="cp-ask" role="group" aria-labelledby="cp-ask">
      <h3 id="cp-ask">{i18n.t('Unpublish "{title}"?', { title })}</h3>
      <p>{i18n.t('Shoppers who open the link will see "Page Not Found" with links back to the shop. All sections stay in the draft. You can publish the page again.')}</p>
      <div className="cp-line">
        <button type="button" className="he-primary" aria-disabled={busy || undefined} onClick={async () => {
          if (busy) return
          await unpublish()
          // Leave the focus alone if staff opened another page or are typing. Safari does not focus a clicked button.
          if (question.current && !document.activeElement?.matches('input, textarea')) heading.current?.focus()
          setAsking(false)
        }}>{i18n.t('Unpublish')}</button>
        <button type="button" className="he-text" ref={cancel} aria-disabled={busy || undefined} onClick={() => { if (busy) return; setAsking(false); requestAnimationFrame(() => change.current?.focus()) }}>{i18n.t('Cancel')}</button>
      </div>
    </div>}
    <form className="cp-rule" noValidate onSubmit={event => {
      event.preventDefault()
      setChecked(true)
      if (conflict) latest.current?.focus()
      else if (missing) focusField(missing)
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
      {conflict && <div className="he-warning cp-line" role="alert">
        <p>{i18n.t('Another editor saved changes. Reload to open the latest version.')} {i18n.t('Unsaved changes will be lost.')}</p>
        <button type="button" ref={latest} className="he-text" onClick={() => { reset(); focusField(`title-${locale}`) }}>{i18n.t('Reload')}</button>
      </div>}
      <div className="cp-line cp-actions">
        <button className="he-primary" aria-disabled={busy || conflict || undefined}>{i18n.t('Save')}</button>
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
