import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../../components/Button'
import { ShopIcon } from '../../../components/shop/ShopIcon'
import { useLocale } from '../../../contexts/LocaleContext'
import { orderProductDocuments, productIdentity, type AdminDocument, type ProductChoice } from '../../../lib/api/documents'
import { afterQuestion } from '../../../lib/afterQuestion'
import { fileSize } from '../../../lib/fileSize'
import { Notice, PublishState, UploadForm, type NewDocument } from './DocumentParts'
import { useDocuments, type Documents } from './useDocuments'

/** `onUnsaved` tells the product screen, which asks before staff leave, whether the dialog holds anything they would lose. */
export function ProductDocumentsEditor({ product, onUnsaved }: { product: ProductChoice; onUnsaved: (unsaved: boolean) => void }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const documents = useDocuments()
  const { library, error, reload, busy, run } = documents
  // The product save and the documents request can finish independently of this dialog.
  const [adding, setAdding] = useState<ProductChoice>()
  const [retry, setRetry] = useState<{ product: string; ids: number[] }>()
  const moved = useRef<{ id: number; by: 1 | -1 }>(undefined)
  const add = useRef<HTMLButtonElement>(null)
  // The list changes height, so return to the button once the new list is on screen.
  const [changes, setChanges] = useState(0)
  const returnToAdd = () => setChanges(n => n + 1)
  useEffect(() => afterQuestion(() => {
    const active = document.activeElement
    if (!changes || !add.current || !active) return
    if (active !== document.body && active !== add.current) {
      // Staff moved on while the document was saving. The new list pushed their field down, so keep it on screen.
      if (add.current.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING) active.scrollIntoView({ block: 'nearest', behavior: 'instant' })
      return
    }
    add.current.focus({ preventScroll: true })
    add.current.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }), [changes])
  const heading = i18n.t('Product documents')
  if (!library) return <section>
    <h3 className="font-semibold">{heading}</h3>
    {error ? <><p role="alert">{i18n.t('Could not load documents.')}</p><Button type="button" variant="ghost" className="min-h-11" onClick={reload}>{i18n.t('Retry')}</Button></>
      : <p role="status">{i18n.t('Loading...')}</p>}
  </section>

  const linked = library.products.find(p => p.id === product.id)?.documents ?? []
  const rows = linked.flatMap(id => library.documents.find(d => d.id === id) ?? [])
  const title = (d: AdminDocument) => d[`title_${locale}`]
  const save = (to: number[], done: string) => run(() => orderProductDocuments(product.id, linked, to), done)

  function move(id: number, by: 1 | -1) {
    if (busy) return
    const to = linked.filter(other => other !== id)
    to.splice(linked.indexOf(id) + by, 0, id)
    moved.current = { id, by }
    void save(to, i18n.t('Document order saved.'))
  }
  // The pressed button is disabled at the end of the list, so continue from the other one.
  function keepFocus(button: HTMLButtonElement | null, id: number, by: 1 | -1, last: boolean) {
    if (!button || !last || moved.current?.id !== id || moved.current.by === by) return
    moved.current = undefined
    const active = document.activeElement
    if (active === document.body || button.parentElement?.contains(active)) button.focus()
  }

  return <section className="space-y-3">
    <h3 className="font-semibold">{heading}</h3>
    <p className="text-sm text-ink-muted">{i18n.t('Document changes are saved immediately, even if you do not save the product.')}</p>
    {rows.length ? <ol className="border-t border-border">{rows.map((d, i) => <li key={d.id} className="flex flex-wrap items-center gap-x-3 border-b border-border py-2">
      <span className="flex max-sm:order-1">
        <Button type="button" variant="ghost" className="grid size-11 place-items-center disabled:opacity-40" disabled={i === 0} aria-disabled={busy || undefined}
          ref={button => keepFocus(button, d.id, -1, i === rows.length - 1)}
          aria-label={i18n.t('Move {name} up', { name: title(d) })} onClick={() => move(d.id, -1)}>
          <span className="rotate-180"><ShopIcon name="down" /></span>
        </Button>
        <Button type="button" variant="ghost" className="grid size-11 place-items-center disabled:opacity-40" disabled={i === rows.length - 1} aria-disabled={busy || undefined}
          ref={button => keepFocus(button, d.id, 1, i === 0)}
          aria-label={i18n.t('Move {name} down', { name: title(d) })} onClick={() => move(d.id, 1)}>
          <ShopIcon name="down" />
        </Button>
      </span>
      <span className="min-w-0 flex-1 max-sm:basis-full">
        <strong className="font-medium">{title(d)}</strong>
        <span className="block text-sm text-ink-muted">{fileSize(i18n, d.size)}{!d.published && <> · {i18n.t('Hidden until published')}</>}</span>
      </span>
      <Button type="button" variant="ghost" className="min-h-11 min-w-11 max-sm:order-1 max-sm:ms-auto" aria-disabled={busy || undefined}
        onClick={async () => {
          if (busy) return
          setRetry(current => current && { ...current, ids: current.ids.filter(id => id !== d.id) })
          if (await save(linked.filter(id => id !== d.id), i18n.t('Removed from this product only. You can add the document again.'))) returnToAdd()
        }}>
        {i18n.t('Remove')} <span className="sr-only">{title(d)}</span>
      </Button>
    </li>)}</ol> : <p>{i18n.t('No documents linked. This section appears on the product page once you add a published document.')}</p>}
    <Button ref={add} type="button" variant="outline" aria-disabled={busy || undefined} onClick={() => { if (!busy) setAdding(product) }}>{i18n.t('Add documents')}</Button>
    <Notice documents={documents} />
    {adding && <AddDocuments documents={documents} product={adding} linked={linked} onUnsaved={onUnsaved}
      retry={retry?.product === productIdentity(adding) ? retry.ids : []}
      onAdd={async ids => {
        const expected = productIdentity(adding)
        setRetry({ product: expected, ids })
        if (await run(() => orderProductDocuments(adding.id, linked, [...linked, ...ids], expected), i18n.t('Added to this product.'))) setRetry(undefined)
        returnToAdd()
      }} onClose={submitted => { setAdding(undefined); if (!submitted) setRetry(undefined); returnToAdd() }} />}
  </section>
}

function AddDocuments({ documents, product, retry, linked, onUnsaved, onAdd, onClose }: {
  documents: Documents; product: ProductChoice; retry: number[]; linked: number[]; onUnsaved: (unsaved: boolean) => void; onAdd: (ids: number[]) => void; onClose: (submitted: boolean) => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const free = documents.library?.documents.filter(d => !linked.includes(d.id)) ?? []
  const [picked, setPicked] = useState(() => retry.filter(id => free.some(d => d.id === id)))
  const [uploading, setUploading] = useState(!free.length)
  const [draft, setDraft] = useState<NewDocument>()
  const dialog = useRef<HTMLDialogElement>(null)
  const unsaved = !!documents.upload || picked.length > 0 || (!!draft && Object.values(draft).some(Boolean))
  useEffect(() => { dialog.current?.showModal() }, [])
  // Before the browser can handle the next event, such as Back right after a paste.
  useLayoutEffect(() => {
    onUnsaved(unsaved)
    return () => onUnsaved(false)
  }, [unsaved, onUnsaved])
  // The close event arrives later, when a file check could already have started the upload.
  function close() {
    documents.cancelUpload()
    dialog.current?.close()
  }

  return <dialog ref={dialog} aria-labelledby="add-documents" onClose={e => { documents.clearRejected(); onClose(e.currentTarget.returnValue === 'add') }}
    onCancel={e => { if (documents.upload) e.preventDefault(); else documents.cancelUpload() }}
    className="m-auto w-[min(36rem,calc(100vw-2rem))] max-h-[88dvh] overflow-y-auto overscroll-contain rounded-lg bg-bg p-5 text-ink backdrop:bg-black/50">
    <div className="mb-3 flex flex-wrap items-start justify-between gap-x-3">
      <h2 id="add-documents" className="min-w-0 flex-1 basis-48 text-lg font-semibold">{i18n.t('Add PDFs to {name}', { name: product[`name_${locale}`] })}</h2>
      {!documents.upload && <Button type="button" variant="ghost" className="min-h-11 min-w-11 shrink-0" onClick={close}>{i18n.t('Close')}</Button>}
    </div>
    {uploading ? <UploadForm documents={documents} product={product} draft={draft} edit={setDraft} onDone={close}
      onCancel={() => { documents.clearRejected(); if (free.length) setUploading(false); else close() }} />
      : <form onSubmit={e => { e.preventDefault(); onAdd(picked); dialog.current?.close('add') }}>
        <ul className="border-t border-border">{free.map(d => <li key={d.id} className="border-b border-border">
          <label className="flex min-h-14 cursor-pointer flex-wrap items-center gap-x-4 py-3">
            <input type="checkbox" className="size-5 shrink-0 accent-primary-button" checked={picked.includes(d.id)}
              onChange={e => setPicked(e.target.checked ? [...picked, d.id] : picked.filter(id => id !== d.id))} />
            <span className="min-w-0 flex-1 basis-32"><strong className="font-medium">{d[`title_${locale}`]}</strong>
              <span className="block text-sm text-ink-muted">{fileSize(i18n, d.size)}</span></span>
            {!d.published && <PublishState published={false} />}
          </label>
        </li>)}</ul>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button type="submit" disabled={!picked.length} className="disabled:opacity-50">{i18n.t('{count, plural, =0 {Add PDFs} one {Add # PDF} other {Add # PDFs}}', { count: picked.length })}</Button>
          <Button type="button" variant="outline" onClick={() => setUploading(true)}>{i18n.t('Upload PDF')}</Button>
        </div>
      </form>}
  </dialog>
}
