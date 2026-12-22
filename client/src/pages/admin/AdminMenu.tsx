import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { useBlocker } from 'react-router-dom'
import { LocaleToggle } from '../../components/LocaleToggle'
import { useAuth } from '../../contexts/AuthContext'
import { useLocale } from '../../contexts/LocaleContext'
import { can } from '../../lib/types'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { fetchApi, HttpError } from '../../lib/api/core'
import type { MenuEditor, MenuGroup, MenuLink, MenuTree } from '../../../../server/lib/menu'
import { Destination, Icon, Locations, Tile } from './menu/MenuParts'
import './homepage/editor.css'
import './menu/editor.css'

type Area = keyof MenuTree
type Selection = { area: Area; group: number; link?: number }
type Field = 'ar' | 'en' | 'url'
const areas = ['header', 'mega', 'footer'] as const

export default function AdminMenu() {
  const { i18n } = useLingui()
  const { user } = useAuth()
  return <div className="he-page he-editor me-page">
    <title>{i18n.t('Menu editor')}</title>
    <meta name="robots" content="noindex,nofollow,noarchive" />
    <header className="he-bar">
      <div className="me-brand"><img src="/g1/crest.png" alt="" />{i18n.t('Al Bahar Perfumes')}</div>
      <a href="/admin" className="he-back" aria-label={i18n.t('Back to admin')}><Icon name="back" /><span>{i18n.t('Back to admin')}</span></a>
      <LocaleToggle />
    </header>
    {can(user, 'manage_pages_and_content') ? <LoadMenu /> : <section className="me-denied" role="alert">
      <Icon name="lock" /><h1>{i18n.t('Access required')}</h1>
      <p>{i18n.t('Ask the owner for the following permission to edit the store menu.')}</p>
      <strong>{i18n.t('Manage pages and content')}</strong>
    </section>}
  </div>
}

function LoadMenu() {
  const { i18n } = useLingui()
  const { data, loading, error, reload } = useAdminFetch(signal => fetchApi<MenuEditor>('/admin/menu', undefined, signal))
  if (loading) return <div className="he-loading" role="status" aria-label={i18n.t('Loading...')} />
  if (error || !data) return <div className="p-6">
    <p role="alert">{i18n.t('Could not open the menu editor. Check your access and try again.')}</p>
    <button className="he-text" onClick={reload}>{i18n.t('Retry')}</button>
  </div>
  return <Editor initial={data} />
}

function first(menu: MenuTree, area: Area): Selection {
  return { area, group: 0, link: menu[area][0]?.items.length ? 0 : undefined }
}

function Editor({ initial }: { initial: MenuEditor }) {
  const { locale } = useLocale()
  const { i18n } = useLingui()
  const [saved, setSaved] = useState(initial)
  const [draft, setDraft] = useState(initial.menu)
  const [selection, setSelection] = useState(() => first(initial.menu, 'mega'))
  const [details, setDetails] = useState(false)
  const [preview, setPreview] = useState<Area>('mega')
  const [modal, setModal] = useState<'remove' | 'access' | 'preview'>()
  const [status, setStatus] = useState<'saving' | 'saved' | 'invalid' | 'conflict' | 'failed' | 'denied' | 'rejected'>()
  const dialog = useRef<HTMLDialogElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const { area, group: gi, link: li } = selection
  const groups = draft[area]
  const group = groups[gi]
  const link = li === undefined ? undefined : group.items[li]
  const item = link ?? group
  const position = li ?? gi
  const length = link ? group.items.length : groups.length
  const other = locale === 'ar' ? 'en' : 'ar'
  const dirty = JSON.stringify(saved.menu) !== JSON.stringify(draft)
  const blocker = useBlocker(dirty)
  const busy = status === 'saving'
  const leaving = blocker.state === 'blocked' && !busy
  const waitingForSave = useRef(false)
  const routes = new Set(saved.pages.map(page => page.url))
  const title = (o: MenuGroup | MenuLink) => o[locale].trim() || i18n.t('Untitled')
  const number = (value: number) => value.toLocaleString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en')
  const messages = {
    saving: i18n.t('Saving...'), saved: i18n.t('Menu saved.'), invalid: i18n.t('Check the marked fields before saving.'),
    conflict: i18n.t('Another editor saved changes. Reload to open the latest version.'),
    failed: i18n.t('Could not confirm the change. Check your connection and reload.'),
    rejected: i18n.t('Menu not saved. Check the labels and destinations.'),
    denied: i18n.t('You do not have access to this page. Ask the owner for permission.'),
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (!dialog.current?.open) saveButton.current?.click()
      }
    }
    function warn(event: BeforeUnloadEvent) { event.preventDefault() }
    document.addEventListener('keydown', shortcut)
    if (dirty) window.addEventListener('beforeunload', warn)
    return () => { document.removeEventListener('keydown', shortcut); window.removeEventListener('beforeunload', warn) }
  }, [dirty])
  useEffect(() => {
    // Back cannot discard an in-flight write. Leave only if the server confirms it.
    if (blocker.state === 'blocked') {
      if (busy) { waitingForSave.current = true; return }
      if (waitingForSave.current || !dirty) {
        waitingForSave.current = false
        if (dirty) blocker.reset()
        else blocker.proceed()
        return
      }
    }
    if (modal || leaving) dialog.current?.showModal()
  }, [modal, leaving, busy, blocker, dirty])

  function select(next: Selection, focus?: Field) {
    setSelection(next)
    setDetails(true)
    requestAnimationFrame(() => {
      const mobile = window.matchMedia('(max-width:760px)').matches
      if (focus || (mobile && !details)) document.getElementById(`menu-${focus ?? locale}`)?.focus()
      const row = document.querySelector('.me-tree [aria-pressed=true]')?.getBoundingClientRect()
      if (!mobile && row && (row.top < 0 || row.bottom > innerHeight - 110)) window.scrollBy(0, row.top - innerHeight / 3)
    })
  }
  function change(edit: (groups: MenuGroup[]) => void) {
    const copy = structuredClone(groups)
    edit(copy)
    setDraft({ ...draft, [area]: copy })
    if (status !== 'conflict' && status !== 'denied') setStatus(undefined)
  }
  function update(field: Field, value: string) {
    change(copy => {
      if (li !== undefined) copy[gi].items[li][field] = value
      else if (field !== 'url') copy[gi][field] = value
    })
  }
  function addLink(index: number) {
    change(copy => copy[index].items.push({ ar: '', en: '', url: '' }))
    select({ area, group: index, link: groups[index].items.length }, locale)
  }
  function move(by: number) {
    const next = position + by
    change(copy => {
      const list = link ? copy[gi].items : copy
      ;[list[next], list[position]] = [list[position], list[next]]
    })
    select(link ? { ...selection, link: next } : { area, group: next })
    if (next === 0 || next === length - 1) {
      requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.me-order button:enabled')?.focus({ preventScroll: true }))
    }
  }
  function remove() {
    dialog.current?.close()
    setModal(undefined)
    change(copy => li === undefined ? copy.splice(gi, 1) : copy[gi].items.splice(li, 1))
    setSelection({ area, group: li === undefined ? 0 : gi })
    setDetails(false)
    requestAnimationFrame(() => {
      const selected = document.querySelector<HTMLButtonElement>('.me-tree [aria-pressed=true]')
      const add = document.querySelector<HTMLButtonElement>('.me-tree .me-head button')
      ;(selected ?? add)?.focus()
    })
  }
  function invalid(o: MenuGroup | MenuLink, known = routes): Field | undefined {
    for (const field of ['ar', 'en'] as const) if (!/[^\s\p{Cf}]/u.test(o[field]) || o[field].trim().length > 90) return field
    if ('url' in o && !known.has(o.url)) return 'url'
  }
  function markInvalid(known: Set<string>) {
    for (const area of areas) {
      for (const [group, g] of draft[area].entries()) {
        for (const [i, o] of [g, ...g.items].entries()) {
          const field = invalid(o, known)
          if (field) {
            setStatus('invalid')
            select({ area, group, link: i ? i - 1 : undefined }, field)
            return true
          }
        }
      }
    }
    return false
  }
  async function save() {
    if (markInvalid(routes)) return
    setStatus('saving')
    try {
      const result = await fetchApi<Pick<MenuEditor, 'revision' | 'menu'>>('/admin/menu', {
        method: 'PUT', body: JSON.stringify({ menu: draft, revision: saved.revision }),
      })
      setSaved({ ...saved, ...result })
      setDraft(result.menu)
      setStatus('saved')
    } catch (error) {
      const code = error instanceof HttpError && error.status
      if (code === 400) {
        // A page may have disappeared since this draft was opened. Keep the edits and revision.
        const latest = await fetchApi<MenuEditor>('/admin/menu').catch(() => null)
        if (latest) {
          setSaved({ ...saved, pages: latest.pages })
          if (markInvalid(new Set(latest.pages.map(page => page.url)))) return
        }
        setStatus('rejected')
        return
      }
      setStatus(code === 409 ? 'conflict' : code === 403 ? 'denied' : 'failed')
    }
  }

  return <div className="me-content">
    <div className="flex items-center justify-between gap-2">
      <h1>{i18n.t('Menu editor')}</h1>
      <button className="me-action" disabled={busy} onClick={() => setModal('access')}><Icon name="lock" />{i18n.t('Staff access')}</button>
    </div>
    <p className="me-intro">{i18n.t('Select a link or group in the tree to edit its details.')}</p>
    <Locations active={area} menu={draft} select={next => { setSelection(first(draft, next)); setDetails(false) }} />
    <div className="he-choice me-panels">
      <button aria-pressed={!details} onClick={() => setDetails(false)}><Icon name="tree" />{i18n.t('Menu tree')}</button>
      <button aria-pressed={details} disabled={!item} onClick={() => setDetails(true)}><Icon name="edit" />{i18n.t('Item details')}</button>
    </div>
    <fieldset className="me-work" data-details={details} disabled={busy || status === 'denied'}>
      <section className="me-tree">
        <div className="me-head">
          <h2><Icon name="tree" />{i18n.t('Menu tree')}</h2>
          {area !== 'header' && <button className="me-action" disabled={groups.length >= 20} onClick={() => {
            change(copy => copy.push({ ar: '', en: '', items: [] }))
            select({ area, group: groups.length }, locale)
          }}><Icon name="plus" />{i18n.t('Add group')}</button>}
        </div>
        {groups.map((g, index) => <div className="me-group" key={index}>
          <button className="me-row" aria-pressed={index === gi && !link} onClick={() => select({ area, group: index })}>
            <Icon name="folder" /><strong>{title(g)}</strong><small>{number(g.items.length)}</small><Icon name={invalid(g) ? 'issue' : 'edit'} />
          </button>
          <div className="me-links">
            {!g.items.length && <p>{i18n.t('There are no links in this group.')}</p>}
            {g.items.map((l, i) => <button className="me-row" key={i} aria-pressed={index === gi && i === li}
              onClick={() => select({ area, group: index, link: i })}>
              <small>{number(i + 1)}</small><Tile link={l} /><span>{title(l)}</span><Icon name={invalid(l) ? 'issue' : 'next'} />
            </button>)}
          </div>
          <button className="me-action me-add" disabled={g.items.length >= 100} onClick={() => addLink(index)}><Icon name="plus" />{i18n.t('Add link')}</button>
        </div>)}
      </section>
      {item && <section className="me-details" aria-label={i18n.t('Item details')}>
        <div className="me-head"><h2><Icon name="edit" />{link ? i18n.t('Link details') : i18n.t('Group details')}</h2>
          <small>{area === 'mega' ? i18n.t('Mega menu') : area === 'header' ? i18n.t('Header') : i18n.t('Footer')}</small>
        </div>
        <div className="me-name"><Tile link={link} /><div><h3>{title(item)}</h3><bdi lang={other}>{item[other]}</bdi></div></div>
        <div className="me-labels">{([locale, other] as const).map(lang => <div key={lang}>
          <label htmlFor={`menu-${lang}`}>{lang === 'ar' ? i18n.t('Arabic label') : i18n.t('English label')}</label>
          <input id={`menu-${lang}`} dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} required maxLength={90} value={item[lang]}
            aria-invalid={invalid(item) === lang} aria-describedby={invalid(item) === lang ? 'menu-required' : undefined}
            onChange={event => update(lang, event.target.value)} />
          {invalid(item) === lang && <small id="menu-required" className="me-error">{item[lang].trim().length > 90
            ? i18n.t('Use 90 characters or fewer.') : i18n.t('Enter a label in this language.')}</small>}
        </div>)}</div>
        {link ? <Destination link={link} pages={saved.pages} known={routes.has(link.url)} change={url => update('url', url)} />
          : <p>{i18n.t('Group titles organize links and have no destination.')}</p>}
        <div className="me-position">
          {li !== undefined && area !== 'header' ? <div>
            <label htmlFor="menu-parent">{i18n.t('Group')}</label>
            <select id="menu-parent" value={gi} onChange={event => {
              const to = Number(event.target.value)
              change(copy => copy[to].items.push(...copy[gi].items.splice(li, 1)))
              select({ area, group: to, link: groups[to].items.length })
            }}>{groups.map((g, i) => <option key={i} value={i} disabled={g.items.length >= 100}>{title(g)}</option>)}</select>
          </div> : <div><span>{i18n.t('Menu location')}</span><strong>{area === 'header' ? i18n.t('Header') : area === 'mega' ? i18n.t('Mega menu') : i18n.t('Footer')}</strong></div>}
          <div><span>{i18n.t('Position')}</span>
            <div className="me-order" aria-live="polite">
              <bdi dir="ltr">{number(position + 1)} / {number(length)}</bdi>
              <button aria-label={i18n.t('Move up')} disabled={!position} onClick={() => move(-1)}><Icon name="up" /></button>
              <button aria-label={i18n.t('Move down')} disabled={position === length - 1} onClick={() => move(1)}><Icon name="down" /></button>
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap justify-between gap-2">
          {!link && <button className="me-action" disabled={group.items.length >= 100} onClick={() => addLink(gi)}><Icon name="plus" />{i18n.t('Add link to group')}</button>}
          {(link || (!group.items.length && area !== 'header')) && <button className="me-action me-error" onClick={() => setModal('remove')}>
            <Icon name="remove" />{link ? i18n.t('Remove link') : i18n.t('Remove group')}
          </button>}
        </div>
      </section>}
    </fieldset>
    <div className="he-publish">
      <div className="he-status" role="status">
        <strong>{status ? messages[status] : dirty ? i18n.t('Unsaved changes') : i18n.t('No unsaved changes')}</strong>
        <small>{i18n.t('Store setting · header and footer')}</small>
      </div>
      <div className="he-buttons">
        <button className="me-action" disabled={busy} onClick={() => { setPreview(area); setModal('preview') }}><Icon name="eye" />{i18n.t('View saved menu')}</button>
        <button ref={saveButton} className="he-primary" onClick={save} disabled={!dirty || busy || status === 'conflict' || status === 'denied'}>
          <Icon name="save" />{i18n.t('Save menu')}
        </button>
      </div>
    </div>
    <dialog ref={dialog} aria-labelledby="menu-dialog" onClose={() => {
      if (leaving) blocker.reset()
      setModal(undefined)
    }} data-preview={modal === 'preview' && !leaving}>
      <div className="me-head"><h2 id="menu-dialog">{leaving ? i18n.t('Discard draft?') : modal === 'preview' ? i18n.t('Saved menu') : modal === 'access' ? i18n.t('Staff access')
        : link ? i18n.t('Remove this link?') : i18n.t('Remove this group?')}</h2>
        <button aria-label={i18n.t('Close')} onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {!leaving && modal === 'access' && <><p>{i18n.t('The owner grants this permission to staff who edit the menu.')}</p><strong>{i18n.t('Manage pages and content')}</strong></>}
      {(leaving || modal === 'remove') && <>
        {leaving ? <p>{i18n.t('Unsaved changes will be lost.')}</p> : <><p><strong>{title(item)}</strong></p><p>{i18n.t('The saved menu stays unchanged until you save.')}</p></>}
        <div className="he-buttons"><button className="he-outline" onClick={() => dialog.current?.close()}>{i18n.t('Cancel')}</button>
          <button className="he-primary" onClick={leaving ? blocker.proceed : remove}>{leaving ? i18n.t('Discard') : i18n.t('Remove')}</button></div></>}
      {!leaving && modal === 'preview' && <>
        <Locations active={preview} menu={saved.menu} select={setPreview} />
        <div className="me-preview" data-footer={preview === 'footer'}>
          {saved.menu[preview].map((g, index) => <section key={index}><strong>{g[locale]}</strong>
            {g.items.map((l, i) => <div key={i}><Tile link={l} />{l[locale]}</div>)}
          </section>)}
        </div>
      </>}
    </dialog>
  </div>
}
