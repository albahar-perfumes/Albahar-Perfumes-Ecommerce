import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { Link, useBlocker, useParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'
import {
  escapeText, fillPolicy, policyLimit, policyProblem, policySettings, policySlugs, policyText, policyTitles, safePolicyHtml, settingText,
  type PolicyEditor, type PolicyProblem, type PolicySetting, type PolicyValues,
} from '../../../../server/lib/policies'
import { HomeLabels } from '../../components/HomeOffer'
import { useAuth } from '../../contexts/AuthContext'
import { useLocale } from '../../contexts/LocaleContext'
import { useSettings } from '../../contexts/SettingsContext'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { HttpError } from '../../lib/api/core'
import type { Bilingual } from '../../lib/api/homepage'
import { getPolicies, updatePolicy } from '../../lib/api/policies'
import { PolicyContent } from '../PolicyPage'
import { cursorLine } from './cursorLine'
import { focusOnMount } from './focusOnMount'
import { EditorBar } from './homepage/EditorBar'
import { Icon } from './menu/MenuParts'
import { editorHtml, findGaps, formatBlocks, linkAddress, readPasted, readPlain, readText, replaceText, shadeSettings, type Language, type Tag } from './policyText'
import { PageState } from './PageState'
import './homepage/editor.css'
import './homepage/sections.css'
import './homepage/pages.css'
import './policyEditor.css'

export default function AdminPolicy() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { slug: address } = useParams()
  const slug = policySlugs.find(slug => slug === address)
  const { stored, settings: shown, failed, reload: reloadSettings } = useSettings()
  const { user } = useAuth()
  const { data, loading, error, reload } = useAdminFetch(getPolicies)
  const page = data?.find(page => page.slug === slug)
  // An editor opens only with this account's own settings. If staff then lose access to the unfinished texts,
  // that editor stays open with what shoppers see. A reload or another policy opens a new editor.
  const showing = loading || error ? undefined : page?.slug
  const [opened, setOpened] = useState<string>()
  const keepOpen = !!opened && opened === showing
  if (opened && !keepOpen) setOpened(undefined)
  else if (!opened && showing && stored) setOpened(showing)
  const settings = stored ?? (keepOpen ? shown : undefined)
  return <div className="he-page">
    <title>{slug ? `${i18n.t('Edit text')}: ${policyTitles[slug][locale]}` : i18n.t('Policy pages')}</title>
    <meta name="robots" content="noindex,nofollow,noarchive" />
    <div className="he-editor">
      <EditorBar />
      {loading || (!settings && !failed) ? <div className="he-loading" role="status" aria-label={i18n.t('Loading...')} />
        : error || !data || !page || !settings || !user ? <div className="p-6">
          <p role="alert">{i18n.t('Could not open this page. Check the link and your access, then try again.')}</p>
          <div className="he-links"><button type="button" className="he-text" onClick={() => { reload(); reloadSettings() }}>{i18n.t('Retry')}</button>
            <Link className="he-text" to="/admin/pages">{i18n.t('All pages')}</Link></div>
        </div>
          : <Editor key={slug} initial={page} staff={user.id} policies={data} values={settings} reload={reload} />}
    </div>
  </div>
}

const settingNames = (): Record<PolicySetting, string> => ({
  deliveryEstimate: i18n.t('Delivery estimate'), cashOrderLimit: i18n.t('Cash order limit (KD)'),
  returnDays: i18n.t('Return window for sealed products (days)'), phone: i18n.t('Phone'),
})
function explain(problem: PolicyProblem, locale: Language) {
  switch (problem.reason) {
    case 'gap': return i18n.t('Fill in the missing details in both languages. Remove all [square brackets] before you publish.')
    case 'estimate': return i18n.t('Before you publish, open Store settings. Complete the delivery estimate and remove the [square brackets].')
    case 'empty': return i18n.t('Add text in both languages before you publish.')
    case 'setting': return i18n.t('Remove the curly brackets { } before you publish. For details like the return window, select "Insert from Store settings".')
    case 'link': return i18n.t('The linked page "{title}" is unpublished. Publish it first or remove the link.', { title: policyTitles[problem.slug][locale] })
  }
}
const messages = () => ({
  saving: i18n.t('Saving...'), saved: i18n.t('Draft saved.'), live: i18n.t('Page published in both languages.'),
  discarded: i18n.t('Draft discarded. Showing the published version.'), tooLarge: i18n.t('Shorten the text before saving.'),
  restored: i18n.t('We restored your unsaved changes. Save the draft to keep them.'),
  conflict: i18n.t('Another editor saved changes. Reload to open the latest version.'),
  invalid: i18n.t('Could not save this text. Remove any formatting you can\'t apply with the toolbar, then try again.'),
  denied: i18n.t('You do not have access to this page. Ask the owner for permission.'),
  failed: i18n.t('Could not confirm the change. Check your connection, then try again.'),
  oldSettings: i18n.t('The latest Store settings haven\'t loaded. Shaded values may be out of date.'),
})

type Format = { tag?: Tag; bold: boolean; link: boolean }
type Question = { kind: 'publish' | 'discard' | 'reload' | 'setting' } | { kind: 'link'; address: string; text?: string; existing: boolean }
const same = (a: Bilingual | null, b: Bilingual | null) => a?.ar === b?.ar && a?.en === b?.en
const savedText = (page: PolicyEditor) => page.draft ?? page.published ?? { ar: '', en: '' }

/** Text that was still unsaved when the sign-in ended. It stays in this tab, for the same person only. */
type Kept = { revision: number; content: Bilingual }
const keptKey = (staff: number, slug: string) => `policy-text:${staff}:${slug}`
function readKept(key: string) {
  try {
    const kept = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Kept | null
    return kept && safePolicyHtml(kept.content.ar) && safePolicyHtml(kept.content.en) ? kept : null
  } catch { return null }
}
function keep(key: string, kept: Kept | null) {
  try {
    if (kept) sessionStorage.setItem(key, JSON.stringify(kept))
    else sessionStorage.removeItem(key)
  } catch { /* Tab storage unavailable. */ }
}

/** Holds the text still when something above it appears or goes away. Safari does not do this itself. Returns how far the text still moved. */
function hold(box: HTMLElement, place: { current: number }) {
  // The preview hides the text, which then has no place.
  const before = place.current, top = place.current = box.offsetParent ? Math.round(box.getBoundingClientRect().top + scrollY) : 0
  if (!before || !top) return 0
  const from = scrollY
  if (from) window.scrollBy({ top: top - before, behavior: 'instant' })
  return top - before - (scrollY - from)
}

/** Leaves room below the text for the fixed buttons. When they grow over the line with the cursor, scrolls just enough to show it. */
function clearButtons(bar: HTMLElement, height: { current: number }, moved = 0) {
  const before = height.current, after = height.current = bar.offsetHeight, field = document.activeElement
  document.documentElement.style.setProperty('--pe-bottom', `${after}px`)
  if (!before || after <= before || !field?.matches('.pe-sheet') || getComputedStyle(bar).position !== 'fixed') return
  const line = cursorLine(field), { top, bottom } = bar.getBoundingClientRect()
  // Staff who scrolled away from the cursor stay where they are.
  if (!line || line.bottom - moved > bottom - before || line.bottom <= top) return
  // The line must not go under the toolbar instead.
  const room = line.top - parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)
  window.scrollBy({ top: Math.max(0, Math.min(line.bottom - top + 12, room)), behavior: 'instant' })
}

const other = { undo: 'redo', redo: 'undo' } as const
const exec = (command: string, value?: string) => document.execCommand(command, false, value)
const around = (range: Range | undefined, selector: string) => {
  const node = range?.commonAncestorContainer
  return (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>(selector)
}

function Editor({ initial, staff, policies, values, reload }: { initial: PolicyEditor; staff: number; policies: PolicyEditor[]; values: PolicyValues; reload: () => void }) {
  useLingui()
  const settingsState = useSettings()
  const { locale } = useLocale()
  const [page, setPage] = useState(initial)
  const key = keptKey(staff, initial.slug)
  const [kept] = useState(() => {
    const kept = readKept(key)
    return kept && !same(kept.content, savedText(initial)) ? kept : null
  })
  const [content, setContent] = useState(kept?.content ?? savedText(initial))
  // A new version replaces what the browser holds in the text boxes.
  const [version, setVersion] = useState(0)
  const [shown, setShown] = useState<Language>(locale)
  const [format, setFormat] = useState<Format>({ bold: false, link: false })
  const [preview, setPreview] = useState<Language>()
  const [busy, setBusy] = useState(false)
  // Someone else changed the page while the kept text waited.
  const newer = !!kept && kept.revision !== initial.revision
  const [stale, setStale] = useState(newer)
  // No one knows whether the last change was saved.
  const [unsure, setUnsure] = useState(false)
  const [status, setStatus] = useState<keyof ReturnType<typeof messages> | undefined>(newer ? 'conflict' : kept ? 'restored' : undefined)
  const [refused, setRefused] = useState<PolicyProblem>()
  const [question, setQuestion] = useState<Question>()
  const sheets = useRef<Partial<Record<Language, HTMLDivElement | null>>>({})
  const last = useRef<Range>(undefined)
  // Browsers cannot undo the shaded values, so the editor keeps its own earlier versions.
  const latest = useRef(content)
  const history = useRef<Record<'undo' | 'redo', { lang: Language; html: string }[]>>({ undo: [], redo: [] })
  const typed = useRef<{ lang: Language; at: number }>(undefined)
  const commanding = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const tools = useRef<HTMLDivElement>(null), buttons = useRef<HTMLDivElement>(null), texts = useRef<HTMLDivElement>(null)
  const textsTop = useRef(0), buttonsHeight = useRef(0)
  // The text to keep if the editor closes without the staff member's decision, for example when the sign-in ends.
  const atRisk = useRef<Kept>(null), dropped = useRef(false)
  const { slug } = page
  const title = policyTitles[slug][locale]
  const languages: Language[] = locale === 'ar' ? ['ar', 'en'] : ['en', 'ar']
  const dirty = unsure || !same(content, savedText(page))
  // Until the server answers, even a return to the earlier text is an edit.
  const unsaved = dirty || busy
  const blocker = useBlocker(({ currentLocation, nextLocation }) => unsaved && currentLocation.pathname !== nextLocation.pathname)
  const leaving = blocker.state === 'blocked'
  // The server also checks the links, because it knows which pages are public now. Staff can try again after publishing the linked page.
  const unfinished = policyProblem(content, policySlugs, values), problem = unfinished ?? refused
  // Shoppers always get the current settings. Staff must not approve the page with older ones.
  const usesSettings = policySettings.some(name => (content.ar + content.en).includes(`{${name}}`))
  const settingsOld = usesSettings && (settingsState.failed || settingsState.pending)
  const settingsWarning = usesSettings && (settingsState.failed || settingsState.slow)
  if (status === 'oldSettings' && !settingsOld) setStatus(undefined)
  const changed = dirty || !!page.draft
  // A refresh starts whenever the window gets focus, so only a failed or slow one disables Publish. A quick one is checked again when staff confirm.
  const canSave = dirty && !busy && !stale, canPublish = changed && !busy && !stale && !unfinished && !settingsWarning

  useEffect(() => { exec('defaultParagraphSeparator', 'p') }, [])
  // Text from an older version keeps that version's number, so a second interruption cannot hide the conflict.
  useLayoutEffect(() => { atRisk.current = unsaved ? { revision: newer ? kept.revision : page.revision, content } : null })
  useLayoutEffect(() => {
    // The editor holds the text now. An older copy must not come back after staff leave.
    keep(key, null)
    return () => { if (!dropped.current) keep(key, atRisk.current) }
  }, [key])
  useLayoutEffect(() => clearButtons(buttons.current!, buttonsHeight, hold(texts.current!, textsTop)))
  // Stop watching as soon as the editor closes, because closing it also changes the size of the page.
  useLayoutEffect(() => {
    let frame = 0
    const { style } = document.documentElement, observer = new ResizeObserver(() => {
      hold(texts.current!, textsTop)
      style.setProperty('--pe-top', `${tools.current?.offsetHeight ?? 0}px`)
      // The page can grow with the buttons, and the observer must not change the size of what it watches.
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => clearButtons(buttons.current!, buttonsHeight))
    })
    // The body also grows when the admin shows a notice above the page.
    for (const element of [document.body, tools.current!, buttons.current!]) observer.observe(element)
    return () => { observer.disconnect(); cancelAnimationFrame(frame); style.removeProperty('--pe-top'); style.removeProperty('--pe-bottom') }
  }, [])
  useEffect(() => { if (question || leaving) dialog.current?.showModal() }, [question, leaving])
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return
      event.preventDefault()
      if (!dialog.current?.open) saveButton.current?.click()
    }
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    document.addEventListener('keydown', keys)
    if (unsaved) window.addEventListener('beforeunload', warn)
    return () => { document.removeEventListener('keydown', keys); window.removeEventListener('beforeunload', warn) }
  }, [unsaved])
  useEffect(() => {
    function follow() {
      const selection = getSelection(), range = selection?.rangeCount ? selection.getRangeAt(0) : undefined
      if (!around(range, '.pe-sheet')) return
      last.current = range?.cloneRange()
      const block = around(range, 'h2, p, li')?.localName as Format['tag'], start = range!.startContainer.parentElement
      setFormat({ tag: block, bold: block !== 'h2' && !!start?.closest('.pe-sheet :is(b, strong)'), link: !!around(range, '.pe-sheet a') })
    }
    document.addEventListener('selectionchange', follow)
    return () => document.removeEventListener('selectionchange', follow)
  }, [])
  // Mark the missing details without changing the text that staff edit.
  useEffect(() => {
    if (!('highlights' in CSS)) return
    const ranges = Object.values(sheets.current).flatMap(sheet => sheet ? findGaps(sheet) : [])
    CSS.highlights.set('policy-gap', new Highlight(...ranges))
    return () => { CSS.highlights.delete('policy-gap') }
  }, [content, version, preview])
  useEffect(() => {
    for (const lang of ['ar', 'en'] as const) sheets.current[lang]?.querySelectorAll<HTMLElement>('[data-setting]').forEach(chip => {
      chip.textContent = settingText(chip.dataset.setting as PolicySetting, values, lang)
    })
  }, [values])

  function write(lang: Language, html: string) {
    latest.current = { ...latest.current, [lang]: html }
    setContent(latest.current); setStatus(undefined); setRefused(undefined)
  }
  /** Records an edit. `at` is the time of a key press, and is missing for a command. */
  function change(lang: Language, at?: number) {
    if (commanding.current) return
    const sheet = sheets.current[lang], before = latest.current[lang]
    if (!sheet) return
    const html = readText(sheet)
    if (html === before) return
    // Undo removes the words typed without a pause, not one letter.
    if (!at || typed.current?.lang !== lang || at - typed.current.at > 1000) history.current.undo.push({ lang, html: before })
    history.current.redo = []
    typed.current = at ? { lang, at } : undefined
    write(lang, html)
  }
  /** Makes one undo step of everything that a command does. Browsers also report commands as typing. */
  function command(lang: Language, act: () => void) {
    commanding.current = true
    try { act() } finally { commanding.current = false }
    change(lang)
  }
  function travel(way: 'undo' | 'redo') {
    const step = history.current[way].pop(), sheet = step && sheets.current[step.lang]
    if (!sheet) return
    const { lang, html } = step
    history.current[other[way]].push({ lang, html: latest.current[lang] })
    typed.current = undefined
    write(lang, html)
    flushSync(() => setShown(lang))
    replaceText(sheet, html, values, lang)
  }
  function show(next: PolicyEditor) {
    latest.current = savedText(next)
    history.current = { undo: [], redo: [] }; typed.current = last.current = undefined
    setPage(next); setContent(latest.current); setVersion(n => n + 1)
    setRefused(undefined); setUnsure(false); setFormat({ bold: false, link: false })
  }

  /** Returns to the text where staff left it. A command always applies to that place. */
  function resume() {
    const kept = around(last.current, '.pe-sheet')
    const sheet = kept?.offsetParent ? kept : languages.map(lang => sheets.current[lang]).find(sheet => sheet?.offsetParent)
    if (!sheet) return
    const range = kept === sheet && last.current ? last.current.cloneRange() : undefined
    sheet.focus({ preventScroll: true })
    const selection = getSelection()!
    if (range) { selection.removeAllRanges(); selection.addRange(range) }
    else if (!selection.rangeCount || !sheet.contains(selection.anchorNode)) selection.collapse(sheet.firstElementChild ?? sheet, 0)
    return { lang: sheet.lang as Language, range: selection.getRangeAt(0) }
  }
  function run(name: Tag | 'bold' | 'undo') {
    if (name === 'undo') return travel('undo')
    const place = resume(), sheet = place && sheets.current[place.lang]
    if (!sheet) return
    command(place.lang, () => {
      if (name === 'bold') exec('bold')
      else formatBlocks(sheet, place.range, name, values, place.lang)
    })
  }
  function askLink() {
    const range = resume()?.range, link = around(range, '.pe-sheet a')
    setQuestion({ kind: 'link', address: link?.getAttribute('href') ?? '', existing: !!link, text: link || range?.toString().trim() ? undefined : '' })
  }
  function setLink(address: string | null, text?: string) {
    const place = resume(), link = around(place?.range, '.pe-sheet a')
    if (!place) return
    command(place.lang, () => {
      if (link) getSelection()!.selectAllChildren(link)
      if (address === null) exec('unlink')
      else if (text !== undefined && !link) {
        // The selection can hold a line break without any words.
        getSelection()!.collapseToStart()
        exec('insertHTML', `<a href="${escapeText(address)}">${escapeText(text)}</a>`)
      }
      else exec('createLink', address)
    })
  }
  function insertSetting(name: PolicySetting) {
    const place = resume()
    if (!place) return
    command(place.lang, () => {
      exec('insertText', `{${name}}`)
      const sheet = sheets.current[place.lang]
      if (sheet) shadeSettings(sheet, values, place.lang)
    })
  }
  function paste(event: ClipboardEvent<HTMLDivElement>, lang: Language) {
    event.preventDefault()
    const rich = event.clipboardData.getData('text/html'), plain = event.clipboardData.getData('text/plain')
    const html = rich ? readPasted(rich) : readPlain(plain)
    if (!html) return
    const sheet = event.currentTarget
    command(lang, () => {
      if (format.tag === 'h2') exec('insertText', policyText(html))
      else exec('insertHTML', /^<p>(?:(?!<p>|<h2>|<ul>).)*<\/p>$/.test(html) ? html.slice(3, -4) : html)
      shadeSettings(sheet, values, lang)
    })
  }
  function nextGap() {
    const gaps = languages.flatMap(lang => sheets.current[lang] ? findGaps(sheets.current[lang]).map(range => ({ lang, range })) : [])
    const from = around(last.current, '.pe-sheet') && last.current
    const gap = gaps.find(({ range }) => !from || range.compareBoundaryPoints(Range.START_TO_START, from) > 0) ?? gaps[0]
    if (!gap) return
    flushSync(() => setShown(gap.lang))
    sheets.current[gap.lang]?.focus({ preventScroll: true })
    const selection = getSelection()!
    selection.removeAllRanges(); selection.addRange(gap.range)
    gap.range.startContainer.parentElement?.scrollIntoView({ block: 'center' })
  }

  async function persist(action: 'draft' | 'publish' | 'discard') {
    if (busy) return
    if (action !== 'discard' && Math.max(content.ar.length, content.en.length) > policyLimit) return setStatus('tooLarge')
    if (action === 'publish' && settingsOld) return setStatus('oldSettings')
    const sent = latest.current, done = ({ draft: 'saved', publish: 'live', discard: 'discarded' } as const)[action]
    // Staff can go on writing while this runs. Their newer text stays in the boxes.
    const receive = (next: PolicyEditor) => {
      const typedSince = !same(latest.current, sent)
      if (action === 'discard' && !typedSince) show(next)
      else { setPage(next); setUnsure(false) }
      setRefused(undefined); setStatus(action === 'discard' && typedSince ? undefined : done)
    }
    // Undo must not take the saved words away with the next ones.
    typed.current = undefined
    setBusy(true); setStatus('saving')
    try { receive(await updatePolicy(slug, action, page.revision, action === 'discard' ? undefined : sent)) }
    catch (error) {
      const code = error instanceof HttpError ? error.status : 0
      if (code === 401 || code === 403) setStatus('denied')
      else if (code === 413) setStatus('tooLarge')
      else if (code === 422) {
        // The answer does not apply to text that staff have changed since.
        const problem = (error as HttpError).data as PolicyProblem | undefined, current = same(latest.current, sent)
        setRefused(current ? problem : undefined); setStatus(current && !problem ? 'invalid' : undefined)
      } else if (code === 409 && !unsure) { setStale(true); setStatus('conflict') }
      else {
        // The answer to this change, or to the one before it, was lost. Ask the server what it has.
        const now = await getPolicies().then(list => list.find(page => page.slug === slug), () => undefined)
        // Compare the whole page. One matching text can hide a draft or a publication by someone else.
        const draft = action === 'draft' ? sent : null, published = action === 'publish' ? sent : page.published
        // Someone else can also write the same text, so check who wrote it. Only a publication changes the publication time.
        const republished = now?.publishedBy?.at !== page.publishedBy?.at
        const mine = action === 'draft' ? now?.updated?.id === staff : action === 'publish' ? republished && now?.publishedBy?.id === staff : !republished
        if (now?.revision === page.revision + 1 && same(now.draft, draft) && same(now.published, published) && mine) receive(now)
        else if (now && now.revision !== page.revision) { setStale(true); setStatus('conflict') }
        else { setUnsure(!now); setStatus('failed') }
      }
    } finally { setBusy(false) }
  }
  function discard() {
    if (page.draft && page.published) return void persist('discard')
    show(page); setStatus(undefined)
  }

  const label = messages(), names = settingNames()
  const oldSettings = settingsWarning && <div className="he-warning" role="alert"><Icon name="issue" />
    <span id="pe-settings">{label.oldSettings}</span>
    <button type="button" id="pe-retry" className="he-text" onClick={settingsState.reload}>{i18n.t('Retry')}</button></div>
  const confirmations = {
    publish: [i18n.t('Publish "{title}"?', { title }), i18n.t('Customers will see your changes in Arabic and English right away.'), i18n.t('Publish')],
    discard: page.published ? [i18n.t('Discard draft?'), i18n.t('This removes all edits, including the saved draft.'), i18n.t('Discard')]
      : [i18n.t('Discard unsaved changes?'), i18n.t('You\'ll see the last saved draft again.'), i18n.t('Discard')],
    reload: [i18n.t('Reload the editor?'), i18n.t('Unsaved changes will be lost.'), i18n.t('Reload')],
    leave: [i18n.t('Leave the editor?'), i18n.t('Unsaved changes will be lost.'), i18n.t('Leave')],
  }
  const asking = leaving ? 'leave' : question?.kind === 'link' || question?.kind === 'setting' ? undefined : question?.kind
  const accept = {
    publish: () => persist('publish'), discard,
    reload: () => { dropped.current = true; reload() },
    leave: () => { dropped.current = true; if (blocker.state === 'blocked') blocker.proceed() },
  }
  const pickLanguage = (label: string, picked: Language, pick: (lang: Language) => void, className = '') =>
    <div className={`he-choice ${className}`} role="group" aria-label={label}>{languages.map(lang => <button type="button" key={lang} lang={lang}
      aria-pressed={picked === lang} onClick={() => pick(lang)}>{lang === 'ar' ? 'العربية' : 'English'}</button>)}</div>
  const tool = (command: 'bold' | 'li' | 'undo', name: string, pressed?: boolean, off?: boolean) => <button type="button" aria-label={name} title={name}
    aria-pressed={pressed} aria-disabled={off || undefined} onClick={() => { if (!off) run(command) }}><ToolIcon name={command} /></button>
  const heading = format.tag === 'h2'

  return <>
    {preview && <div className="pe-preview">
      <div className="cp-line"><button type="button" className="he-text" id="pe-back" onClick={() => {
        setPreview(undefined); requestAnimationFrame(() => document.getElementById('pe-preview')?.focus())
      }}><Icon name="back" />{i18n.t('Back to editor')}</button><span className="cp-hint">{i18n.t('Draft preview')} · {i18n.t('Staff only')}</span>
        {pickLanguage(i18n.t('Text language'), preview, setPreview)}</div>
      {oldSettings}
      <div className="storefront" lang={preview} dir={preview === 'ar' ? 'rtl' : 'ltr'} onClickCapture={event => { if ((event.target as Element).closest('a')) event.preventDefault() }}>
        <HomeLabels locale={preview}><PolicyContent slug={slug} html={fillPolicy(content[preview], values, preview)} publishedAt={null}
          live={policies.filter(other => other.published).map(other => other.slug)} /></HomeLabels>
      </div>
    </div>}
    <div className="cp-main pe-main" hidden={!!preview}>
      <Link className="he-text" to={`/admin/pages?policy=${slug}`}><Icon name="back" />{i18n.t('All pages')}</Link>
      <div className="cp-line pe-title"><h1>{title}</h1><PageState live={!!page.published} />
        {(dirty || (page.draft && page.published)) && <span className="cp-hint">{dirty ? i18n.t('Unsaved changes') : i18n.t('Unpublished changes')}</span>}</div>
      {!preview && oldSettings}
      {problem && <div className="he-warning"><Icon name="issue" /><span id="pe-problem">{explain(problem, locale)}</span>
        {problem.reason === 'gap' && <button type="button" className="he-text" onClick={nextGap}>{i18n.t('Select text in brackets')}</button>}</div>}
      {pickLanguage(i18n.t('Text language'), shown, lang => { if (lang !== shown) { setShown(lang); setFormat({ bold: false, link: false }) } }, 'pe-language')}
      <div className="pe-tools" ref={tools} role="group" aria-label={i18n.t('Text formatting')} onMouseDown={event => event.preventDefault()}>
        <div className="he-choice">
          <button type="button" aria-pressed={format.tag === 'p'} onClick={() => run('p')}>{i18n.t('Paragraph')}</button>
          <button type="button" aria-pressed={heading} onClick={() => run('h2')}>{i18n.t('Heading')}</button>
        </div>
        {tool('bold', i18n.t('Bold'), format.bold, heading)}
        {tool('li', i18n.t('Bulleted list'), format.tag === 'li')}
        <button type="button" aria-label={format.link ? i18n.t('Edit link') : i18n.t('Insert link')} title={format.link ? i18n.t('Edit link') : i18n.t('Insert link')}
          aria-disabled={heading || undefined} onClick={() => { if (!heading) askLink() }}><Icon name="link" /></button>
        {tool('undo', i18n.t('Undo'))}
        <button type="button" className="he-action" aria-disabled={heading || undefined} onClick={() => { if (!heading) setQuestion({ kind: 'setting' }) }}>
          <ToolIcon name="setting" />{i18n.t('Insert from Store settings')}</button>
      </div>
      <div className="pe-two" ref={texts}>{languages.map(lang => <section key={lang} data-shown={shown === lang}>
        <h2 lang={lang}>{lang === 'ar' ? 'العربية' : 'English'}</h2>
        <Sheet key={version} lang={lang} label={`${title}, ${lang === 'ar' ? 'العربية' : 'English'}`} html={content[lang]} values={values}
          mount={sheet => { sheets.current[lang] = sheet }} change={at => change(lang, at)} travel={travel} paste={event => paste(event, lang)} describedBy={problem && 'pe-problem'} />
      </section>)}</div>
      {/\{\w+\}/.test(content.ar + content.en) && <p className="cp-hint">{i18n.t('Change shaded values in Store settings.')}</p>}
      <div className="he-publish" ref={buttons}>
        <div className="he-status"><span><span role="status">{status && !(status === 'oldSettings' && settingsWarning) ? label[status] : ''}</span>
          {/* In a long text the warning is off the screen, so the fixed buttons repeat it. Screen readers already get the warning itself. */}
          {settingsWarning && <span aria-hidden="true"> {label.oldSettings}</span>}</span>
          {stale && <button type="button" className="he-text" onClick={() => setQuestion({ kind: 'reload' })}>{i18n.t('Reload')}</button>}
          {!stale && (dirty || (page.draft && page.published)) && <button type="button" className="he-text" aria-disabled={busy || undefined}
            onClick={() => { if (!busy) setQuestion({ kind: 'discard' }) }}>{i18n.t('Discard')}</button>}
        </div>
        <div className="he-buttons">
          <button type="button" className="he-action" id="pe-preview" onClick={() => {
            // On a phone, show the language that staff are editing.
            setPreview(sheets.current[locale]?.offsetParent ? locale : shown)
            requestAnimationFrame(() => { window.scrollTo(0, 0); document.getElementById('pe-back')?.focus() })
          }}>
            <Icon name="eye" />{i18n.t('Preview')}</button>
          <button type="button" className="he-outline" ref={saveButton} aria-disabled={!canSave || undefined} onClick={() => { if (canSave) void persist('draft') }}>
            <Icon name="save" />{i18n.t('Save draft')}</button>
          <button type="button" className="he-primary" aria-disabled={!canPublish || undefined} aria-describedby={problem ? 'pe-problem' : settingsWarning ? 'pe-settings' : undefined}
            onClick={() => {
              if (canPublish) setQuestion({ kind: 'publish' })
              else if (settingsWarning) focusOnMount(document.getElementById('pe-retry'))
            }}>{i18n.t('Publish')}</button>
        </div>
      </div>
    </div>
    <dialog ref={dialog} aria-labelledby="pe-question" onClose={() => { setQuestion(undefined); if (blocker.state === 'blocked') blocker.reset() }}>
      {asking ? <>
        <h2 id="pe-question">{confirmations[asking][0]}</h2><p>{confirmations[asking][1]}</p>
        <div className="he-buttons">
          <button type="button" className="he-text" onClick={() => dialog.current?.close()}>{i18n.t('Cancel')}</button>
          <button type="button" className="he-primary" onClick={() => { const act = accept[asking]; if (!leaving) dialog.current?.close(); void act() }}>{confirmations[asking][2]}</button>
        </div>
      </> : question?.kind === 'link' ? <LinkForm {...question} close={() => dialog.current?.close()} submit={(address, text) => { dialog.current?.close(); setLink(address, text) }} />
        : question?.kind === 'setting' && <>
          <h2 id="pe-question">{i18n.t('Insert from Store settings')}</h2>
          <p>{i18n.t('When you change a value in Store settings, this page updates automatically.')}</p>
          {policySettings.map(name => <button type="button" className="he-type" key={name} onClick={() => { dialog.current?.close(); insertSetting(name) }}>
            <span>{names[name]}</span><bdi className="cp-hint">{settingText(name, values, locale)}</bdi></button>)}
          <div className="he-buttons"><button type="button" className="he-text" onClick={() => dialog.current?.close()}>{i18n.t('Cancel')}</button></div>
        </>}
    </dialog>
  </>
}

function Sheet({ lang, label, html, values, mount, change, travel, paste, describedBy }: {
  lang: Language; label: string; html: string; values: PolicyValues; describedBy?: string
  mount: (sheet: HTMLDivElement | null) => void; change: (at: number) => void; travel: (way: 'undo' | 'redo') => void
  paste: (event: ClipboardEvent<HTMLDivElement>) => void
}) {
  // The browser owns this text after the first render.
  const [first] = useState(() => ({ __html: editorHtml(html, values, lang) }))
  function keys(event: ReactKeyboardEvent) {
    if (!event.ctrlKey && !event.metaKey) return
    const key = event.key.toLowerCase()
    if (key === 'z' || key === 'y') { event.preventDefault(); travel(key === 'y' || event.shiftKey ? 'redo' : 'undo') }
    // The page has no italic or underlined text, and headings are never bold.
    if (key === 'i' || key === 'u' || (key === 'b' && around(getSelection()?.getRangeAt(0), 'h2'))) event.preventDefault()
  }
  // Phones and the browser's own menu undo without a key.
  function undo(event: InputEvent) {
    const way = event.inputType === 'historyUndo' ? 'undo' : event.inputType === 'historyRedo' ? 'redo' : undefined
    if (way) { event.preventDefault(); travel(way) }
  }
  const undoRef = useRef(undo), node = useRef<HTMLDivElement>(null)
  useEffect(() => { undoRef.current = undo })
  useEffect(() => {
    const sheet = node.current!, listen = (event: InputEvent) => undoRef.current(event)
    sheet.addEventListener('beforeinput', listen)
    return () => sheet.removeEventListener('beforeinput', listen)
  }, [])
  return <div ref={sheet => { node.current = sheet; mount(sheet) }} className="pe-sheet policy-words" lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} contentEditable suppressContentEditableWarning
    role="textbox" aria-multiline="true" aria-label={label} aria-describedby={describedBy} spellCheck
    onInput={event => change(event.timeStamp)} onPaste={paste} onDrop={event => event.preventDefault()} onKeyDown={keys} dangerouslySetInnerHTML={first} />
}

function LinkForm({ address: before, text, existing, close, submit }: {
  address: string; text?: string; existing: boolean; close: () => void; submit: (address: string | null, text?: string) => void
}) {
  const [value, setValue] = useState(before)
  const [words, setWords] = useState(text)
  const [checked, setChecked] = useState(false)
  const address = linkAddress(value), noWords = words !== undefined && !words.trim()
  return <form noValidate onSubmit={event => {
    event.preventDefault()
    setChecked(true)
    if (address && !noWords) submit(address, words?.trim())
    else event.currentTarget.querySelector<HTMLInputElement>(address ? '[name=words]' : '[name=address]')?.focus()
  }}>
    <h2 id="pe-question">{existing ? i18n.t('Edit link') : i18n.t('Insert link')}</h2>
    {words !== undefined && <label className="he-copy">{i18n.t('Link text')}
      <input name="words" value={words} aria-invalid={(checked && noWords) || undefined} onChange={event => setWords(event.target.value)} /></label>}
    <label className="he-copy">{i18n.t('Web address, email or phone number')}
      <input name="address" value={value} dir="ltr" spellCheck={false} autoCapitalize="none" autoComplete="off" aria-invalid={(checked && !address) || undefined}
        aria-describedby="pe-address" onChange={event => setValue(event.target.value)} /></label>
    <p id="pe-address" className="cp-hint" data-failed={checked && !address} aria-live="polite">{checked && !address
      ? i18n.t('Enter a store path such as /contact, a web address starting with https://, an email address or a phone number.')
      : i18n.t('For a store page, enter a path such as /contact.')}</p>
    <div className="he-buttons">
      {existing && <button type="button" className="he-text cp-danger" onClick={() => submit(null)}>{i18n.t('Remove link')}</button>}
      <button type="button" className="he-text" onClick={close}>{i18n.t('Cancel')}</button>
      <button className="he-primary">{existing ? i18n.t('Save') : i18n.t('Insert link')}</button>
    </div>
  </form>
}

const toolPaths = {
  bold: 'M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z', li: 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
  undo: 'M4 9h11a5 5 0 0 1 0 10H8M8 5 4 9l4 4', setting: 'M4 7h10m4 0h2M4 17h2m4 0h10M14 4v6M8 14v6',
}
function ToolIcon({ name }: { name: keyof typeof toolPaths }) {
  return <svg width="19" height="19" aria-hidden="true" className={name === 'undo' ? 'rtl:scale-x-[-1]' : ''} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={toolPaths[name]} /></svg>
}
