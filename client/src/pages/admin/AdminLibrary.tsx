import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PageState } from '../../components/PageState'
import { Seo } from '../../components/Seo'
import { BookCover } from '../../components/shop/BookCover'
import { ShopIcon } from '../../components/shop/ShopIcon'
import { useLocale } from '../../contexts/LocaleContext'
import { fetchPdf } from '../../lib/api/core'
import { pdfLimit } from '../../lib/api/documents'
import { bookPath, changeBook, coverMissing, deleteBook, getBooks, orderBooks, uploadBook, type AdminBook, type BookChange, type BookLanguage } from '../../lib/api/library'
import { afterQuestion } from '../../lib/afterQuestion'
import { fileSize } from '../../lib/fileSize'
import { Notice, PdfPicker, PublishState, UploadStatus } from './documents/DocumentParts'
import { usePdfList, type Explain, type UploadTarget } from './documents/useDocuments'
import { BookFields, CoverPicker, LanguageChoice, type BookWords } from './library/LibraryParts'
import { useCovers } from './library/useCovers'
import { UnsavedChanges } from './UnsavedChanges'

type Draft = Omit<BookChange, 'published'>
type Books = ReturnType<typeof useBooks>
type Covers = ReturnType<typeof useCovers>

const isChanged = (b: AdminBook, draft: Draft) => (Object.keys(draft) as (keyof Draft)[]).some(key => draft[key] !== b[key])

function useBooks() {
  const { i18n } = useLingui()
  // A metadata save or reorder refreshes every book. It doesn't mean staff saw the new PDFs.
  const [versions, setVersions] = useState<Record<number, string>>({})
  function remember(book: AdminBook) {
    setVersions(current => ({ ...current, [book.id]: book.file_version }))
  }
  const list = usePdfList(getBooks, uploadBook, i18n.t('Enter the title and description in both Arabic and English. Choose the language of the PDF.'))
  return { ...list, versions, remember }
}

export default function AdminLibrary() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const books = useBooks()
  const { library, loading, error, busy, run } = books
  const [open, setOpen] = useState<number | 'new' | null>(null)
  // Phones show either the list or one book. Wider screens show both.
  const [listing, setListing] = useState(true)
  // Keep unsaved edits when staff look at another book.
  const [drafts, setDrafts] = useState<Record<number, Draft>>({})
  // Kept here too, so a phone can show the list and come back to the same new book.
  const [newBook, setNewBook] = useState(blank)
  const covers = useCovers((target, cover) => target === 'new' ? editNew({ cover }) : editBook(target, { cover }))
  const [deleting, setDeleting] = useState<AdminBook>()
  const heading = useRef<HTMLHeadingElement>(null)
  const detail = useRef<HTMLHeadingElement>(null)
  const row = useRef<HTMLButtonElement>(null)
  const moved = useRef<{ id: number; by: 1 | -1 }>(undefined)
  const [focus, setFocus] = useState<{ target: 'detail' | 'row' | 'heading' }>()
  useEffect(() => {
    if (focus) return afterQuestion(() => ({ detail, row, heading })[focus.target].current?.focus())
  }, [focus])

  // Both change the latest draft, because a cover can finish uploading while staff type.
  function editNew(change: Partial<NewBook>) {
    setNewBook(current => ({ ...current, ...change }))
  }
  function editBook(id: number, change?: Draft) {
    setDrafts(current => ({ ...current, [id]: change ? { ...current[id], ...change } : {} }))
  }
  /** Keeps a missing cover with the book it belongs to. Staff may be looking at another book by then. */
  function explain(target: UploadTarget, name: string): Explain {
    return reason => {
      if (reason !== coverMissing) return false
      covers.lose(target, name)
      return true
    }
  }
  function clearNew() {
    setNewBook(blank)
    books.clearRejected('new')
    covers.forget('new')
  }
  function show(next: typeof open, target: 'detail' | 'row' | 'heading') {
    setFocus({ target })
    setOpen(next)
    setListing(target !== 'detail')
  }
  function openRow(id: number) {
    show(id, 'detail')
    // The list stays in place on wider screens, so keep focus on the pressed row.
    if (window.matchMedia('(width >= 48rem)').matches) setFocus(undefined)
  }

  const page = i18n.t('Library books')
  const list = library?.books ?? []
  const ids = list.map(b => b.id)
  // Each failure stays until staff replace or remove the missing cover, or cancel the book.
  // Hidden while a change runs, so that a screen reader announces a repeated failure again.
  const failures = busy ? [] : (['new', ...ids] as const).flatMap(target => covers.lost[target] ?? [])
    .map(name => i18n.t('Could not save "{title}". The cover image is no longer available.', { title: name }))
  const shown = open === 'new' ? undefined : list.find(b => b.id === open) ?? list[0]
  if (shown && !(shown.id in books.versions)) books.remember(shown)
  const title = (b: AdminBook) => b[`title_${locale}`]
  const detailOpen = !listing && (open === 'new' || list.some(b => b.id === open))
  const unsaved = !!books.upload || Object.values(covers.uploads).some(upload => upload?.percent !== undefined)
    || (Object.keys(newBook) as (keyof NewBook)[]).some(key => newBook[key] !== blank[key]) || list.some(b => isChanged(b, drafts[b.id] ?? {}))

  function move(id: number, by: 1 | -1) {
    if (busy) return
    const to = ids.filter(other => other !== id)
    to.splice(ids.indexOf(id) + by, 0, id)
    moved.current = { id, by }
    void run(() => orderBooks(ids, to), i18n.t('Book order saved.'))
  }
  // The pressed button is disabled at the end of the list, so continue from the other one.
  function keepFocus(button: HTMLButtonElement | null, id: number, by: 1 | -1, last: boolean) {
    if (!button || !last || moved.current?.id !== id || moved.current.by === by) return
    moved.current = undefined
    const active = document.activeElement
    if (active === document.body || button.parentElement?.contains(active)) button.focus()
  }

  return <div className="max-w-6xl">
    <Seo title={page} />
    <div className={`mb-6 flex flex-wrap items-center justify-between gap-3 ${detailOpen ? 'max-md:hidden' : ''}`}>
      <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold">{page}</h1>
      {library && open !== 'new' && <Button aria-disabled={busy || undefined} onClick={() => { if (!busy) show('new', 'detail') }}>{i18n.t('Add a book')}</Button>}
    </div>
    <PageState loading={loading} error={!library && error ? i18n.t('Could not load the library.') : null}>
      {!list.length && open !== 'new' ? <div className="border-t border-border py-12 text-center">
        <h2 className="text-lg font-semibold">{i18n.t('No books yet')}</h2>
        <p>{i18n.t('Upload the PDF and enter the title and description. The book stays hidden until you publish it.')}</p>
      </div> : <div className="grid items-start gap-9 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        {list.length > 0 && <div className={detailOpen ? 'max-md:hidden' : ''}>
          <p className="mb-2 text-sm text-ink-muted">{i18n.t('Use the arrows to reorder books. Shoppers see only published books in that order.')}</p>
          <ol className="border-t border-border">{list.map((b, i) => <li key={b.id} className="flex items-center border-b border-border">
            <button type="button" ref={b === shown ? row : undefined} aria-pressed={b === shown} onClick={() => openRow(b.id)}
              className="grid min-w-0 flex-1 cursor-pointer grid-cols-[48px_minmax(0,1fr)] items-center gap-3.5 py-2.5 text-start hover:bg-surface-raised md:px-2.5 md:aria-pressed:bg-surface-raised md:aria-pressed:font-semibold">
              <BookCover cover={b.cover} title={title(b)} lang={locale} size={96} />
              <span className="min-w-0">
                <span className="block">{title(b)}</span>
                <span className="block text-sm font-normal text-ink-muted">{b.language === 'ar' ? i18n.t('In Arabic') : i18n.t('In English')} · {fileSize(i18n, b.size)}</span>
                {!b.published && <PublishState published={false} />}
              </span>
            </button>
            <span className="flex shrink-0">
              <Button type="button" variant="ghost" className="grid size-11 place-items-center disabled:opacity-40" disabled={i === 0} aria-disabled={busy || undefined}
                ref={button => keepFocus(button, b.id, -1, i === list.length - 1)} aria-label={i18n.t('Move {name} up', { name: title(b) })} onClick={() => move(b.id, -1)}>
                <span className="rotate-180"><ShopIcon name="down" /></span>
              </Button>
              <Button type="button" variant="ghost" className="grid size-11 place-items-center disabled:opacity-40" disabled={i === list.length - 1} aria-disabled={busy || undefined}
                ref={button => keepFocus(button, b.id, 1, i === 0)} aria-label={i18n.t('Move {name} down', { name: title(b) })} onClick={() => move(b.id, 1)}>
                <ShopIcon name="down" />
              </Button>
            </span>
          </li>)}</ol>
        </div>}
        <section className={`min-w-0 space-y-5 ${detailOpen ? '' : 'max-md:hidden'} ${list.length ? '' : 'md:col-span-2 md:max-w-3xl'}`}>
          <Button variant="ghost" className="flex min-h-11 items-center gap-2 md:hidden" onClick={() => show(shown?.id ?? null, shown ? 'row' : 'heading')}>
            <span className="rotate-180"><ShopIcon name="arrow" /></span>{i18n.t('All books')}
          </Button>
          {!shown ? <>
            <h2 ref={detail} tabIndex={-1} className="text-lg font-semibold">{i18n.t('Add a book')}</h2>
            <AddBook books={books} covers={covers} draft={newBook} edit={editNew} explain={explain('new', newBook[`title_${locale}`])}
              onDone={id => { clearNew(); show(id, 'detail') }} onCancel={() => { clearNew(); show(null, 'heading') }} />
          </> : <BookEditor key={shown.id} heading={detail} book={shown} title={title(shown)} books={books} covers={covers}
            draft={drafts[shown.id] ?? {}} edit={change => editBook(shown.id, change)} explain={explain(shown.id, title(shown))}
            onDelete={() => setDeleting(shown)} />}
        </section>
      </div>}
    </PageState>
    <Notice documents={books} failures={failures} />
    <UnsavedChanges when={unsaved} />
    {deleting && <ConfirmDialog onCancel={() => setDeleting(undefined)}
      message={i18n.t('Delete "{title}"? Shoppers will lose access to its page and PDF. You cannot undo this in the admin.', { title: title(deleting) })}
      onConfirm={async () => {
        setDeleting(undefined)
        if (!await run(() => deleteBook(deleting), i18n.t('Book deleted.'))) return
        covers.forget(deleting.id)
        show(null, 'heading')
      }} />}
  </div>
}

type NewBook = BookWords & { language?: BookLanguage; cover: string | null; file?: File }
const blank: NewBook = { title_ar: '', title_en: '', description_ar: '', description_en: '', cover: null }

function AddBook({ books, covers, draft, edit, explain, onDone, onCancel }: {
  books: Books; covers: Covers; draft: NewBook; edit: (change: Partial<NewBook>) => void
  explain: Explain; onDone: (id: number) => void; onCancel: () => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { upload, send, busy } = books
  const { cover: chosen, language, file, ...words } = draft
  return <form className="space-y-5" onSubmit={async e => {
    e.preventDefault()
    if (!file || !language || busy) return
    const uploaded = await books.hold(covers.finished('new'))
    if (uploaded === undefined) return
    const id = await send({ ...words, language, cover: (uploaded ?? chosen) ?? undefined }, file, i18n.t('Book uploaded. Publish it to show it in the Perfume library.'), explain)
    if (id) onDone(id)
  }}>
    <CoverPicker cover={chosen} title={draft[`title_${locale}`]} lang={locale} busy={busy} {...covers.uploads.new} lost={covers.lost.new !== undefined}
      onPick={image => covers.pick('new', image)} onRemove={() => { covers.forget('new'); edit({ cover: null }) }} />
    <LanguageChoice value={language} readOnly={busy} onChange={next => edit({ language: next })} />
    <BookFields value={draft} readOnly={busy} onChange={edit} />
    <UploadStatus documents={books} target="new" />
    {upload?.target !== 'new' && <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <PdfPicker label={file ? i18n.t('Change PDF') : i18n.t('Choose a PDF')} busy={busy} required={!file}
          onPick={next => { books.clearRejected('new'); edit({ file: next }) }} />
        {file && <span className="text-sm"><bdi>{file.name}</bdi> · {fileSize(i18n, file.size)}</span>}
      </div>
      <p className="text-sm text-ink-muted">{i18n.t('PDF only, up to {limit}. Hidden from customers until published.', { limit: fileSize(i18n, pdfLimit) })}</p>
      <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-border pt-4">
        <Button type="submit" aria-disabled={busy}>{i18n.t('Upload book')}</Button>
        <Button type="button" variant="ghost" className="min-h-11 min-w-11" onClick={() => { books.cancelUpload(); onCancel() }}>{i18n.t('Cancel')}</Button>
      </div>
    </>}
  </form>
}

function BookEditor({ heading, book: b, title, books, covers, draft, edit, explain, onDelete }: {
  heading: React.Ref<HTMLHeadingElement>; book: AdminBook; title: string; books: Books; covers: Covers; draft: Draft
  /** Adds a change to the latest draft, or clears the draft when given undefined. */
  edit: (change: Draft | undefined) => void; explain: Explain; onDelete: () => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { run, send, say, upload, busy } = books
  const changed = books.versions[b.id] !== b.file_version
  // A save clears the draft, so edits made while it runs would be lost.
  const locked = busy && !upload
  const next = { ...b, ...draft }
  const dirty = isChanged(b, draft)
  const link = `${window.location.origin}${bookPath(b.slug)}`
  const pdf = `/admin/library/${b.id}/file?lang=${locale}`
  async function review(e: React.MouseEvent<HTMLAnchorElement>) {
    if (!changed) return
    e.preventDefault()
    say(undefined)
    const tab = window.open('about:blank', '_blank')
    if (tab) {
      tab.opener = null
      try {
        const file = await fetchPdf(pdf)
        if (tab.closed) return
        const url = URL.createObjectURL(file)
        setTimeout(() => URL.revokeObjectURL(url), 60000)
        tab.location.replace(url)
        books.remember(b)
        books.clearRejected(b.id)
        return
      } catch { tab.close() }
    }
    say({ failed: true, text: i18n.t('Could not open the PDF. Try again.') })
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      say({ text: i18n.t('Link copied!') })
    } catch { say({ failed: true, text: i18n.t('Could not copy the link. Select the link and copy it manually.') }) }
  }

  return <>
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
      <h2 ref={heading} tabIndex={-1} className="min-w-0 flex-1 basis-60 text-lg font-semibold">{title}</h2>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 max-sm:w-full max-sm:justify-between">
        <PublishState published={b.published} />
        <Button variant="outline" className="!px-5 !py-2 min-h-11 shrink-0" aria-disabled={busy || undefined} disabled={changed && !b.published}
          onClick={() => run(() => changeBook(b, { published: !b.published }), b.published
            ? i18n.t('Book unpublished. Shoppers can no longer open its page or PDF.') : i18n.t('Book published.'))}>
          {b.published ? i18n.t('Unpublish') : i18n.t('Publish')}
        </Button>
      </div>
    </div>
    <form className="space-y-5" onSubmit={async e => {
      e.preventDefault()
      if (busy) return
      const uploaded = await books.hold(covers.finished(b.id))
      if (uploaded === undefined) return
      const change = uploaded === null ? draft : { ...draft, cover: uploaded }
      if (!dirty && uploaded === null) return say({ text: i18n.t('No unsaved changes') })
      if (!await run(() => changeBook(b, change), i18n.t('Book saved.'), explain)) return
      edit(undefined)
      covers.forget(b.id)
    }}>
      <CoverPicker cover={next.cover} title={next[`title_${locale}`]} lang={locale} busy={locked} {...covers.uploads[b.id]} lost={covers.lost[b.id] !== undefined}
        onPick={image => covers.pick(b.id, image)} onRemove={() => { covers.forget(b.id); edit({ cover: null }) }} />
      {upload?.target !== b.id && <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md bg-surface-raised px-4 py-3">
        <span className="me-auto"><bdi>PDF</bdi> · {fileSize(i18n, b.size)}</span>
        <a className="inline-flex min-h-11 min-w-11 items-center gap-2 hover:underline" target="_blank" rel="noopener" href={`/api${pdf}`} onClick={review}>
          <ShopIcon name="open" />{i18n.t('Open')} <span className="sr-only"><bdi>{title}</bdi> {i18n.t('(opens in a new tab)')}</span>
        </a>
        <PdfPicker key={b.file_version} label={i18n.t('Replace file')} busy={busy || changed}
          onPick={file => send(b.id, file, i18n.t('File replaced. The link has not changed.'), undefined, {
            published: b.published, version: b.file_version,
            onSaved: list => {
              const saved = list.books.find(book => book.id === b.id)
              if (saved) books.remember(saved)
            },
          })} />
      </div>}
      {changed ? <p role="alert" className="text-destructive">{i18n.t('The PDF changed. Open the new PDF to review it before trying again.')}</p>
        : <UploadStatus documents={books} target={b.id} live={b.published} />}
      <div className="flex flex-wrap items-center gap-x-4 text-sm">
        <span className="font-semibold">{i18n.t('Public link')}</span>
        <bdi dir="ltr" className="min-w-0 break-all select-all">{link}</bdi>
        <Button type="button" variant="ghost" className="min-h-11 min-w-11" onClick={copy}>{i18n.t('Copy link')}</Button>
        {!b.published && <p className="w-full text-ink-muted">{i18n.t('Shoppers can use this link once you publish the book.')}</p>}
      </div>
      <LanguageChoice value={next.language} readOnly={locked} onChange={language => edit({ language })} />
      <BookFields value={next} readOnly={locked} onChange={edit} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-4">
        <Button type="submit" aria-disabled={busy || undefined}>{i18n.t('Save')}</Button>
        {dirty && <span className="text-sm">{i18n.t('Unsaved changes')}</span>}
        <Button type="button" variant="ghost" className="ms-auto min-h-11 !text-destructive" aria-disabled={busy || undefined} disabled={changed} onClick={() => { if (!busy) onDelete() }}>{i18n.t('Delete book')}</Button>
      </div>
    </form>
  </>
}
