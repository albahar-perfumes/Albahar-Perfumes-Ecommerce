import { useLingui } from '@lingui/react'
import { Button } from '../../../components/Button'
import { Input, Textarea } from '../../../components/Input'
import { BookCover } from '../../../components/shop/BookCover'
import { ShopIcon } from '../../../components/shop/ShopIcon'
import { useLocale } from '../../../contexts/LocaleContext'
import { documentTitleLimit } from '../../../lib/api/documents'
import { bookDescriptionLimit, type AdminBook, type BookLanguage } from '../../../lib/api/library'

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
      <input type="radio" name="book-language" required className="size-5 accent-primary-button" checked={value === lang} aria-disabled={readOnly || undefined}
        onChange={() => { if (!readOnly) onChange(lang) }} />
      {lang === 'ar' ? i18n.t('Arabic') : i18n.t('English')}
    </label>)}
  </fieldset>
}

export function CoverPicker({ cover, title, lang, busy, percent, problem, lost, onPick, onRemove }: {
  cover: string | null; title: string; lang: BookLanguage; busy: boolean
  percent?: number; problem?: string; lost: boolean; onPick: (file: File) => void; onRemove: () => void
}) {
  const { i18n } = useLingui()
  const locked = busy || percent !== undefined
  return <div className="grid grid-cols-[104px_minmax(0,1fr)] items-start gap-4 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-6">
    <BookCover cover={cover} title={title} lang={lang} size={300} alt={cover ? i18n.t('Book cover preview') : ''} />
    <div className="grid justify-items-start gap-2">
      <label aria-disabled={locked || undefined} className="relative inline-flex min-h-11 items-center gap-2 rounded-md border border-primary-text px-5 py-2 text-primary-text hover:bg-primary-dim/20 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary">
        <ShopIcon name="upload" /><span>{cover ? i18n.t('Replace cover') : i18n.t('Choose a cover')}</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" className="absolute inset-0 size-full cursor-pointer opacity-0 file:cursor-pointer"
          onClick={e => { if (locked) e.preventDefault() }} onDrop={e => { if (locked) e.preventDefault() }}
          onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file && !locked) onPick(file) }} />
      </label>
      {percent !== undefined && <p role="status" className="text-sm">{i18n.t('Uploading')} <bdi className="tabular-nums">{percent}%</bdi></p>}
      {cover && percent === undefined && <Button type="button" variant="ghost" className="min-h-11" aria-disabled={busy || undefined}
        onClick={() => { if (!busy) onRemove() }}>{i18n.t('Remove cover')}</Button>}
      <p className="text-sm text-ink-muted">{i18n.t('Choose a JPG, PNG or WebP image up to 8 MB. A 3:4 image fits without cropping. If you skip the image, the shop shows the title on a plain cover.')}</p>
      {lost && <p role="alert" className="rounded-md bg-error-subtle px-3 py-2 text-sm text-destructive">{i18n.t('The cover image is no longer available. Select "Replace cover" to choose the image again or "Remove cover" to continue without a cover.')}</p>}
      {problem && <p role="alert" className="rounded-md bg-error-subtle px-3 py-2 text-sm text-destructive">{problem}</p>}
    </div>
  </div>
}
