import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../../components/Button'
import { Input, Textarea } from '../../../components/Input'
import { BookCover } from '../../../components/shop/BookCover'
import { ShopIcon } from '../../../components/shop/ShopIcon'
import { useLocale } from '../../../contexts/LocaleContext'
import { HttpError } from '../../../lib/api/core'
import { documentTitleLimit } from '../../../lib/api/documents'
import { bookDescriptionLimit, coverLimit, uploadCover, type AdminBook, type BookLanguage } from '../../../lib/api/library'
import { fileSize } from '../../../lib/fileSize'

export type BookWords = Pick<AdminBook, 'title_ar' | 'title_en' | 'description_ar' | 'description_en'>

/** The title and description in each language, with the staff member's own language first. */
export function BookFields({ value, readOnly, onChange }: { value: BookWords; readOnly: boolean; onChange: (next: Partial<BookWords>) => void }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const labels = {
    ar: [i18n.t('Arabic title'), i18n.t('Arabic description')],
    en: [i18n.t('English title'), i18n.t('English description')],
  }
  return <div className="grid gap-4 sm:grid-cols-2">
    {(locale === 'ar' ? ['ar', 'en'] as const : ['en', 'ar'] as const).map(lang => {
      const text = { lang, dir: lang === 'ar' ? 'rtl' : 'ltr', readOnly, required: true, className: 'mt-1 text-base font-normal' }
      return <div key={lang} className="grid content-start gap-4 text-sm">
        <label className="font-medium">{labels[lang][0]}
          <Input {...text} maxLength={documentTitleLimit} value={value[`title_${lang}`]} onChange={e => onChange({ [`title_${lang}`]: e.target.value })} />
        </label>
        <label className="font-medium">{labels[lang][1]}
          <Textarea {...text} className={`${text.className} resize-y`} rows={4} maxLength={bookDescriptionLimit} value={value[`description_${lang}`]}
            onChange={e => onChange({ [`description_${lang}`]: e.target.value })} />
        </label>
      </div>
    })}
  </div>
}

export function LanguageChoice({ value, readOnly, onChange }: { value?: BookLanguage; readOnly: boolean; onChange: (lang: BookLanguage) => void }) {
  const { i18n } = useLingui()
  return <fieldset className="flex flex-wrap items-center gap-x-6">
    <legend className="float-start me-6 text-sm font-medium">{i18n.t('Book language')}</legend>
    {(['ar', 'en'] as const).map(lang => <label key={lang} className="inline-flex min-h-11 cursor-pointer items-center gap-2">
      <input type="radio" name="book-language" required className="size-5 accent-primary-button" checked={value === lang}
        onChange={() => { if (!readOnly) onChange(lang) }} />
      {lang === 'ar' ? i18n.t('Arabic') : i18n.t('English')}
    </label>)}
  </fieldset>
}

/** Uploads a photo as soon as staff pick it. The book uses it once staff save. */
export function CoverPicker({ cover, title, lang, busy, onChange, onUploading }: {
  cover: string | null; title: string; lang: BookLanguage; busy: boolean; onChange: (cover: string | null) => void
  /** Gets the running upload, which resolves to the new cover, or to undefined when it fails. */
  onUploading: (upload: Promise<string | undefined> | undefined) => void
}) {
  const { i18n } = useLingui()
  const [percent, setPercent] = useState<number>()
  const [problem, setProblem] = useState('')
  const uploading = useRef<AbortController>(undefined)
  useEffect(() => () => uploading.current?.abort(), [])

  function pick(file: File) {
    setProblem('')
    if (file.size > coverLimit) return setProblem(i18n.t('Choose a cover image no larger than {limit}.', { limit: fileSize(i18n, coverLimit) }))
    const controller = new AbortController()
    uploading.current = controller
    setPercent(0)
    const upload = uploadCover(file, setPercent, controller.signal).then(name => {
      onChange(name)
      return name
    }, (e: unknown) => {
      if (controller.signal.aborted) return undefined
      const status = e instanceof HttpError ? e.status : 0
      setProblem(status === 415 ? i18n.t('Choose a still JPG, PNG or WebP image up to 32 megapixels.')
        : status === 413 ? i18n.t('Choose a cover image no larger than {limit}.', { limit: fileSize(i18n, coverLimit) })
        : i18n.t('Could not upload the cover. Check your connection and try again.'))
      return undefined
    }).finally(() => {
      setPercent(undefined)
      onUploading(undefined)
    })
    onUploading(upload)
  }

  const locked = busy || percent !== undefined
  return <div className="grid grid-cols-[104px_minmax(0,1fr)] items-start gap-4 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-6">
    <BookCover cover={cover} title={title} lang={lang} size={300} alt={cover ? i18n.t('Book cover preview') : ''} />
    <div className="grid justify-items-start gap-2">
      <label aria-disabled={locked || undefined} className="relative inline-flex min-h-11 items-center gap-2 rounded-md border border-primary-text px-5 py-2 text-primary-text hover:bg-primary-dim/20 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary">
        <ShopIcon name="upload" /><span>{cover ? i18n.t('Replace cover') : i18n.t('Choose a cover')}</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" className="absolute inset-0 size-full cursor-pointer opacity-0 file:cursor-pointer"
          onClick={e => { if (locked) e.preventDefault() }}
          onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) pick(file) }} />
      </label>
      {percent !== undefined && <p role="status" className="text-sm">{i18n.t('Uploading')} <bdi className="tabular-nums">{percent}%</bdi></p>}
      {cover && percent === undefined && <Button type="button" variant="ghost" className="min-h-11" aria-disabled={busy || undefined}
        onClick={() => { if (!busy) onChange(null) }}>{i18n.t('Remove cover')}</Button>}
      <p className="text-sm text-ink-muted">{i18n.t('Choose a JPG, PNG or WebP image up to 8 MB. A 3:4 image fits without cropping. If you skip the image, the shop shows the title on a plain cover.')}</p>
      {problem && <p role="alert" className="rounded-md bg-error-subtle px-3 py-2 text-sm text-destructive">{problem}</p>}
    </div>
  </div>
}
