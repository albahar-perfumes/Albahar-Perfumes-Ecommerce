import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Input } from '../../components/Input'
import { PageState } from '../../components/PageState'
import { Seo } from '../../components/Seo'
import { ShopIcon } from '../../components/shop/ShopIcon'
import { ShopPhoto } from '../../components/shop/ShopPhoto'
import { useLocale } from '../../contexts/LocaleContext'
import { changeDocument, deleteDocument, documentFileChanged, productIdentity, type AdminDocument, type DocumentChange, type DocumentLibrary, type DocumentProduct, type SelectedProduct } from '../../lib/api/documents'
import { afterQuestion } from '../../lib/afterQuestion'
import { fileSize } from '../../lib/fileSize'
import { shopImages } from '../../lib/shopImages'
import { Notice, PdfPicker, PublishState, TitleFields, UploadForm, UploadStatus, type NewDocument } from './documents/DocumentParts'
import { useDocuments } from './documents/useDocuments'
import { UnsavedChanges } from './UnsavedChanges'

type Draft = Omit<DocumentChange, 'published' | 'add'> & { add?: SelectedProduct[] }
const fileConflict = (reason: string) => reason === documentFileChanged

/** What a draft would change in the saved document. */
function changesOf(d: AdminDocument, draft: Draft, library: DocumentLibrary | null) {
  const { remove = [] } = draft
  // A refresh can replace a product under the same ID. Keep only choices that still match.
  const add = draft.add?.filter(choice => library?.products.some(p => p.id === choice.id && productIdentity(p) === choice.product_was)) ?? []
  const titles = { title_ar: draft.title_ar ?? d.title_ar, title_en: draft.title_en ?? d.title_en }
  return { titles, add, remove, dirty: titles.title_ar !== d.title_ar || titles.title_en !== d.title_en || add.length > 0 || remove.length > 0 }
}

export default function AdminDocuments() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const documents = useDocuments()
  const { library, loading, error, busy, run } = documents
  const [open, setOpen] = useState<number | 'new' | null>(null)
  // Phones show either the list or one document. Wider screens show both.
  const [listing, setListing] = useState(true)
  // Keep unsaved edits when staff look at another document.
  const [drafts, setDrafts] = useState<Record<number, Draft>>({})
  const [newDocument, setNewDocument] = useState<NewDocument>()
  const [deleting, setDeleting] = useState<AdminDocument>()
  const [seen, setSeen] = useState<Record<number, string>>({})
  const heading = useRef<HTMLHeadingElement>(null)
  const detail = useRef<HTMLHeadingElement>(null)
  const row = useRef<HTMLButtonElement>(null)
  const [focus, setFocus] = useState<{ target: 'detail' | 'row' | 'heading' }>()
  useEffect(() => {
    if (focus) return afterQuestion(() => ({ detail, row, heading })[focus.target].current?.focus())
  }, [focus])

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

  const page = i18n.t({ id: 'admin.documents', message: 'Product documents' })
  const list = library?.documents ?? []
  const shown = open === 'new' ? undefined : list.find(d => d.id === open) ?? list[0]
  // Every save refreshes the entire list. Keep the file staff saw until they open the new PDF or replace it themselves.
  if (shown && !(shown.id in seen)) setSeen({ ...seen, [shown.id]: shown.file_version })
  if (shown && open === null) setOpen(shown.id)
  const title = (d: AdminDocument) => d[`title_${locale}`]
  const linked = (id: number) => library?.products.filter(p => p.documents.includes(id)) ?? []
  const products = (count: number) => i18n.t('{count, plural, =0 {No products} one {# product} other {# products}}', { count })
  const detailOpen = !listing && (open === 'new' || list.some(d => d.id === open))
  const unsaved = !!documents.upload || (!!newDocument && Object.values(newDocument).some(Boolean)) || list.some(d => changesOf(d, drafts[d.id] ?? {}, library).dirty)

  return <div className="max-w-6xl">
    <Seo title={page} />
    <div className={`mb-6 flex flex-wrap items-center justify-between gap-3 ${detailOpen ? 'max-md:hidden' : ''}`}>
      <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold">{page}</h1>
      {library && open !== 'new' && <Button aria-disabled={busy || undefined} onClick={() => { if (!busy) show('new', 'detail') }}>{i18n.t('Upload a document')}</Button>}
    </div>
    <PageState loading={loading} error={!library && error ? i18n.t('Could not load documents.') : null}>
      {!list.length && open !== 'new' ? <div className="border-t border-border py-12 text-center">
        <h2 className="text-lg font-semibold">{i18n.t('No documents yet')}</h2>
        <p>{i18n.t('Upload a PDF and choose the products. Publish the document to show it on their pages.')}</p>
      </div> : <div className="grid items-start gap-9 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        {list.length > 0 && <ul className={`border-t border-border ${detailOpen ? 'max-md:hidden' : ''}`}>{list.map(d => <li key={d.id} className="border-b border-border">
          <button type="button" ref={d === shown ? row : undefined} aria-pressed={d === shown} onClick={() => openRow(d.id)}
            className="flex min-h-16 w-full cursor-pointer flex-wrap items-center justify-between gap-x-4 py-3 text-start hover:bg-surface-raised md:px-3 md:aria-pressed:bg-surface-raised md:aria-pressed:font-semibold">
            <span className="min-w-0 flex-1 basis-40">{title(d)}<span className="block text-sm font-normal text-ink-muted">{products(linked(d.id).length)} · {fileSize(i18n, d.size)}</span></span>
            {!d.published && <PublishState published={false} />}
          </button>
        </li>)}</ul>}
        <section className={`min-w-0 space-y-5 ${detailOpen ? '' : 'max-md:hidden'} ${list.length ? '' : 'md:col-span-2 md:max-w-2xl'}`}>
          <Button variant="ghost" className="flex min-h-11 items-center gap-2 md:hidden" onClick={() => show(shown?.id ?? null, shown ? 'row' : 'heading')}>
            <span className="rotate-180"><ShopIcon name="arrow" /></span>{i18n.t('All documents')}
          </Button>
          {!shown ? <>
            <h2 ref={detail} tabIndex={-1} className="text-lg font-semibold">{i18n.t('Upload a document')}</h2>
            <UploadForm documents={documents} draft={newDocument} edit={setNewDocument} onDone={id => show(id, 'detail')}
              onCancel={() => { documents.clearRejected('new'); show(null, 'heading') }} />
          </> : <DocumentEditor key={shown.id} heading={detail} document={shown} title={title(shown)} documents={documents} linked={linked(shown.id)}
            changed={seen[shown.id] !== shown.file_version}
            onReview={version => setSeen(current => ({ ...current, [shown.id]: version }))}
            draft={drafts[shown.id] ?? {}} setDraft={draft => setDrafts(current => ({ ...current, [shown.id]: draft }))}
            onDelete={() => setDeleting(shown)} />}
        </section>
      </div>}
    </PageState>
    <Notice documents={documents} />
    <UnsavedChanges when={unsaved} />
    {deleting && <ConfirmDialog onCancel={() => setDeleting(undefined)}
      message={i18n.t('Delete "{title}"? {products} linked. The link will show "Page Not Found". You cannot undo this here.', { title: title(deleting), products: products(linked(deleting.id).length) })}
      onConfirm={async () => {
        setDeleting(undefined)
        if (await run(() => deleteDocument(deleting.id, deleting.file_version), i18n.t('Document deleted.'), fileConflict)) show(null, 'heading')
      }} />}
  </div>
}

function DocumentEditor({ heading, document: d, title, documents, linked, draft, setDraft, changed, onReview, onDelete }: {
  heading: React.Ref<HTMLHeadingElement>; document: AdminDocument; title: string; documents: ReturnType<typeof useDocuments>
  changed: boolean; onReview: (version: string) => void
  linked: DocumentProduct[]; draft: Draft; setDraft: (draft: Draft) => void; onDelete: () => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { library, busy, run, send, say, upload } = documents
  // A save clears the draft, so edits made while it runs would be lost.
  const locked = busy && !upload
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const { titles, add, remove, dirty } = changesOf(d, draft, library)
  const chosen = library?.products.filter(p => add.some(choice => choice.id === p.id) || (linked.includes(p) && !remove.includes(p.id))) ?? []
  const term = query.trim().toLowerCase()
  const matches = term ? library?.products.filter(p => !chosen.includes(p) && `${p.name_ar}\n${p.name_en}`.toLowerCase().includes(term)).slice(0, 8) ?? [] : []
  const link = `${window.location.origin}/documents/${d.public_id}`
  const name = (p: DocumentProduct) => p[`name_${locale}`]
  const photo = (p: DocumentProduct) => <span className="size-11 shrink-0 bg-surface [&_:is(picture,img)]:size-full [&_img]:object-cover"><ShopPhoto src={shopImages(p.images)[0]} size={44} /></span>

  function toggle(p: DocumentProduct, include: boolean) {
    if (locked) return
    const saved = linked.includes(p)
    setDraft({ ...draft, add: include && !saved ? [...add, { id: p.id, product_was: productIdentity(p) }] : add.filter(choice => choice.id !== p.id),
      remove: !include && saved ? [...remove, p.id] : remove.filter(id => id !== p.id) })
    setQuery('')
    search.current?.focus()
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
        <PublishState published={d.published} />
        <Button variant="outline" className="!px-5 !py-2 min-h-11 shrink-0" aria-disabled={busy || undefined} disabled={changed && !d.published}
          onClick={() => run(() => changeDocument(d.id, { published: !d.published }, d.file_version), d.published
            ? i18n.t('Document unpublished. The link now shows "Page Not Found".') : i18n.t('Document published.'), fileConflict)}>
          {d.published ? i18n.t('Unpublish') : i18n.t('Publish')}
        </Button>
      </div>
    </div>
    {changed && <p role="alert" className="text-destructive">{i18n.t('The PDF for "{title}" changed. Open the new file to review it before publishing, replacing or deleting it.', { title })}</p>}
    {upload?.target !== d.id && <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md bg-surface-raised px-4 py-3">
      <span className="me-auto"><bdi>PDF</bdi> · {fileSize(i18n, d.size)}</span>
      <a className="inline-flex min-h-11 min-w-11 items-center gap-2 hover:underline" target="_blank" rel="noopener" onClick={() => onReview(d.file_version)} href={`/api/admin/documents/${d.id}/file?lang=${locale}`}>
        <ShopIcon name="open" />{i18n.t('Open')} <span className="sr-only">{i18n.t('(opens in a new tab)')}</span>
      </a>
      <PdfPicker key={d.file_version} label={i18n.t('Replace file')} busy={busy || changed}
        onPick={file => send(d.id, file, i18n.t('File replaced. The link has not changed.'), fileConflict, {
          published: d.published, version: d.file_version,
          onSaved: list => onReview(list.documents.find(doc => doc.id === d.id)!.file_version),
        })} />
    </div>}
    <UploadStatus documents={documents} target={d.id} live={d.published} />
    <div className="flex flex-wrap items-center gap-x-4 text-sm">
      <span className="font-semibold">{i18n.t('Public link')}</span>
      <bdi dir="ltr" className="min-w-0 break-all select-all">{link}</bdi>
      <Button variant="ghost" className="min-h-11 min-w-11" onClick={copy}>{i18n.t('Copy link')}</Button>
      {!d.published && <p className="w-full text-ink-muted">{i18n.t('The link shows "Page Not Found" until you publish the document.')}</p>}
    </div>
    <form className="space-y-5" onSubmit={async e => {
      e.preventDefault()
      if (!dirty) return say({ text: i18n.t('No unsaved changes') })
      if (await run(() => changeDocument(d.id, { ...draft, add }), i18n.t('Document saved.'))) setDraft({})
    }}>
      <TitleFields value={titles} readOnly={locked} onChange={next => setDraft({ ...draft, ...next })} />
      <div>
        <h3 className="mb-2 font-semibold">{i18n.t('Linked products')}</h3>
        {draft.add && add.length < draft.add.length && <p role="alert" className="text-destructive">{i18n.t('A selected product changed. Check the list and choose the product again.')}</p>}
        {chosen.length ? <ul className="flex flex-wrap gap-2">{chosen.map(p => <li key={p.id} className="flex max-w-full items-center gap-3 rounded-sm border border-border">
          {photo(p)}<span className="min-w-0 py-1">{name(p)}</span>
          <Button type="button" variant="ghost" className="grid size-11 shrink-0 place-items-center" aria-disabled={locked || undefined} aria-label={i18n.t('Remove {name}', { name: name(p) })} onClick={() => toggle(p, false)}><ShopIcon name="close" /></Button>
        </li>)}</ul> : <p className="text-ink-muted">{i18n.t('No products linked.')}</p>}
      </div>
      <div>
        <label className="text-sm font-medium">{i18n.t('Add a product')}
          <Input ref={search} type="search" className="mt-1 text-base font-normal" value={query} placeholder={i18n.t('Product name')} autoComplete="off"
            onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} />
        </label>
        {matches.length > 0 && <ul className="mt-2 rounded-sm border border-border">{matches.map(p => <li key={p.id} className="border-border not-first:border-t">
          <button type="button" aria-disabled={locked || undefined} className="flex min-h-14 w-full cursor-pointer items-center gap-3 p-1 text-start hover:bg-surface-raised" onClick={() => toggle(p, true)}>
            {photo(p)}<span className="min-w-0 flex-1">{name(p)}</span><span className="pe-3"><ShopIcon name="plus" /></span>
          </button>
        </li>)}</ul>}
        <p role="status" className="mt-2 text-sm text-ink-muted empty:hidden">{term && !matches.length ? i18n.t('No matching products to add.') : ''}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-4">
        <Button type="submit" aria-disabled={busy || undefined}>{i18n.t('Save')}</Button>
        {dirty && <span className="text-sm">{i18n.t('Unsaved changes')}</span>}
        <Button type="button" variant="ghost" className="ms-auto min-h-11 !text-destructive" disabled={changed} onClick={() => { if (!busy) onDelete() }}>{i18n.t('Delete document')}</Button>
      </div>
    </form>
  </>
}
