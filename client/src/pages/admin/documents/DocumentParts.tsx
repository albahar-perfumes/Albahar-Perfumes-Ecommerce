import { useRef } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../../components/Button'
import { Textarea } from '../../../components/Input'
import { ShopIcon } from '../../../components/shop/ShopIcon'
import { documentTitleLimit, pdfLimit, productIdentity, type AdminDocument, type ProductChoice } from '../../../lib/api/documents'
import { fileSize } from '../../../lib/fileSize'
import type { Documents, PdfList, UploadTarget } from './useDocuments'
import './documents.css'

type Titles = Pick<AdminDocument, 'title_ar' | 'title_en'>
export type NewDocument = Titles & { file?: File }

export function TitleFields({ value, readOnly, onChange }: { value: Titles; readOnly: boolean; onChange: (next: Partial<Titles>) => void }) {
  const { i18n } = useLingui()
  return <div className="grid sm:grid-cols-2 gap-4 text-sm">
    {(['ar', 'en'] as const).map(lang => <label key={lang} className="font-medium">
      {lang === 'ar' ? i18n.t('Arabic title') : i18n.t('English title')}
      <Textarea lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} className="mt-1 text-base font-normal resize-y" rows={3} required readOnly={readOnly}
        maxLength={documentTitleLimit} value={value[`title_${lang}`]}
        onChange={e => onChange({ [`title_${lang}`]: e.target.value.replace(/\n/g, ' ') })} />
    </label>)}
  </div>
}

export function PublishState({ published }: Pick<AdminDocument, 'published'>) {
  const { i18n } = useLingui()
  return <span className={`text-sm whitespace-nowrap ${published ? 'text-ink-muted' : 'font-semibold text-primary-text'}`}>
    {published ? i18n.t('Published') : i18n.t('Not published')}
  </span>
}

/** A file input styled as a button. The native input stays on top, so it keeps its keyboard and validation behaviour.
 * While busy it refuses files but stays enabled, because a disabled input loses focus. */
export function PdfPicker({ label, busy = false, required = false, onPick }: {
  label: string; busy?: boolean; required?: boolean; onPick: (file: File) => void
}) {
  return <label aria-disabled={busy || undefined} className="relative inline-flex min-h-11 items-center gap-2 rounded-md border border-primary-text px-5 py-2 text-primary-text hover:bg-primary-dim/20 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary">
    <ShopIcon name="upload" /><span>{label}</span>
    <input type="file" accept="application/pdf,.pdf" required={required} className="absolute inset-0 size-full cursor-pointer opacity-0 file:cursor-pointer"
      onClick={e => { if (busy) e.preventDefault() }} onDrop={e => { if (busy) e.preventDefault() }}
      onChange={e => {
        const file = e.target.files?.[0]
        if (busy) e.target.value = ''
        else if (file) onPick(file)
      }} />
  </label>
}

/** Upload progress, or the reason the last file was not accepted. */
export function UploadStatus({ documents: { upload, rejected, missing, cancelUpload }, target, live = false }: {
  documents: PdfList; target: UploadTarget; live?: boolean
}) {
  const { i18n } = useLingui()
  if (upload?.target === target) {
    const { percent } = upload
    const label = percent === 100 ? i18n.t('Saving') : target === 'new' ? i18n.t('Uploading') : i18n.t('Replacing')
    return <div className="rounded-md bg-surface-raised px-4 py-3">
      <div className="flex min-h-11 flex-wrap items-center gap-x-4">
        <strong className="me-auto font-semibold" role="status">{label}</strong>
        <bdi className="tabular-nums">{percent}%</bdi>
        {percent < 100 && <Button type="button" variant="ghost" className="min-h-11 min-w-11" onClick={cancelUpload}>{i18n.t('Cancel')}</Button>}
      </div>
      <progress className="block h-2 w-full accent-primary-button" max={100} value={percent} aria-label={label} />
      {live && <p className="mt-2 text-sm text-ink-muted">{i18n.t('Customers can still open the current file until the upload finishes. The link stays the same.')}</p>}
    </div>
  }
  const reason = rejected[target]
  if (!reason) return null
  const { problem, name } = reason
  const [heading, advice] = {
    type: [i18n.t('This file is not a PDF'), i18n.t('Save the document as a PDF, then choose that file. Changing the file name alone does not convert it.')],
    incomplete: [i18n.t('This PDF is incomplete'), i18n.t('Save or download the PDF again, then choose the new file.')],
    size: [i18n.t('The file is larger than {limit}', { limit: fileSize(i18n, pdfLimit) }), i18n.t('Reduce the PDF size, then choose it again.')],
    titles: [i18n.t('The file was not uploaded'), missing],
    published: [i18n.t('The file was not uploaded'), i18n.t('Someone published this PDF. Review the current file before choosing a replacement. Customers will see the replacement immediately.')],
    product: [i18n.t('The file was not uploaded'), i18n.t('This product changed. Reload the product page and check the product before adding documents.')],
    failed: [i18n.t('Could not confirm the upload'), i18n.t('Check your connection and the document list before trying again.')],
  }[problem]
  return <div role="alert" className="rounded-md bg-error-subtle px-4 py-3 text-destructive">
    <strong className="font-semibold">{heading}</strong>
    <p><bdi>{name}</bdi></p>
    <p>{advice}</p>
  </div>
}

/** `draft` belongs to the parent, so it stays when staff open another document. */
export function UploadForm({ documents, product, draft, edit, onDone, onCancel }: {
  documents: Documents; product?: ProductChoice; draft?: NewDocument; edit: (draft?: NewDocument) => void; onDone: (id: number) => void; onCancel: () => void
}) {
  const { i18n } = useLingui()
  const { busy, upload, send } = documents
  const { file, ...titles } = draft ?? { title_ar: '', title_en: '' }
  return <form className="space-y-4" onSubmit={async e => {
    e.preventDefault()
    if (!file) return
    const id = await send({ ...titles, product_id: product?.id, product_was: product && productIdentity(product) }, file, i18n.t('Document uploaded. Publish it in Product documents.'))
    if (!id) return
    edit(undefined)
    onDone(id)
  }}>
    <TitleFields value={titles} readOnly={busy} onChange={next => edit({ ...titles, file, ...next })} />
    <UploadStatus documents={documents} target="new" />
    {upload?.target !== 'new' && <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <PdfPicker label={file ? i18n.t('Change PDF') : i18n.t('Choose a PDF')} busy={busy} required={!file}
          onPick={next => { documents.clearRejected(); edit({ ...titles, file: next }) }} />
        {file && <span className="text-sm"><bdi>{file.name}</bdi> · {fileSize(i18n, file.size)}</span>}
      </div>
      <p className="text-sm text-ink-muted">{i18n.t('PDF only, up to {limit}. Hidden from customers until published.', { limit: fileSize(i18n, pdfLimit) })}</p>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <Button type="submit" aria-disabled={busy}>{i18n.t('Upload')}</Button>
        <Button type="button" variant="ghost" className="min-h-11 min-w-11" onClick={() => { documents.cancelUpload(); edit(undefined); onCancel() }}>{i18n.t('Cancel')}</Button>
      </div>
    </>}
  </form>
}

/** The result of the last change, below any `failures` that staff still have to fix. */
export function Notice({ documents: { notice, busy, refresh }, failures = [] }: { documents: PdfList; failures?: string[] }) {
  const { i18n } = useLingui()
  const box = useRef<HTMLDivElement>(null)
  const failed = notice?.failed || failures.length > 0
  return <div ref={box} tabIndex={-1} role={failed ? 'alert' : 'status'}
    className={notice || failed ? `document-notice ms-auto mt-6 w-fit max-w-[calc(100%-60px)] rounded-md border px-3 py-2 ${failed ? 'border-destructive bg-error-subtle text-destructive' : 'border-border bg-surface-raised'}` : 'sr-only'}>
    {failures.map((text, i) => <p key={i}>{text}</p>)}
    {notice?.text}
    {notice?.stale && <Button type="button" variant="ghost" className="ms-3 min-h-11 min-w-11 underline" aria-disabled={busy || undefined} onClick={async () => { await refresh(); box.current?.focus() }}>{i18n.t('Retry')}</Button>}
  </div>
}
