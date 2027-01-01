import { useRef } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../components/Button'
import { Textarea } from '../../components/Input'
import { ShopIcon } from '../../components/shop/ShopIcon'
import { ShopPhoto } from '../../components/shop/ShopPhoto'
import { shopPhoto } from '../../lib/shopImages'
import type { ProductDetails, ProductText } from '../../lib/types'

function TextPair({ label, value, onChange, rows = 2 }: {
  label: string; value?: ProductText; onChange: (next: ProductText) => void; rows?: number
}) {
  const { i18n } = useLingui()
  return <div className="grid sm:grid-cols-2 gap-3 text-sm">
    {(['ar', 'en'] as const).map(lang => <label key={lang}>
      {lang === 'ar' ? i18n.t('{field} (AR)', { field: label }) : i18n.t('{field} (EN)', { field: label })}
      <Textarea lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} className="mt-1 min-h-11 resize-y" rows={rows}
        maxLength={4000} value={value?.[lang] ?? ''} onChange={e => onChange({ ...value, [lang]: e.target.value })} />
    </label>)}
  </div>
}

type FieldsProps = { details?: ProductDetails; onChange: (details: ProductDetails) => void }

export function ProductFields({ details = {}, onChange }: FieldsProps) {
  const { i18n } = useLingui()
  const faq = details.faq ?? []
  const addingQuestion = useRef(false)
  const fields = { top: i18n.t('Top'), heart: i18n.t('Heart'), base: i18n.t('Base'),
    ingredients: i18n.t('Ingredients'), usage: i18n.t('How to use') }
  return <div className="space-y-3">
    <h3 className="font-semibold">{i18n.t('Fragrance notes')}</h3>
    {(Object.keys(fields) as (keyof typeof fields)[]).map(key => <TextPair key={key} label={fields[key]}
      value={details[key]} onChange={value => onChange({ ...details, [key]: value })}
      rows={key === 'ingredients' || key === 'usage' ? 3 : 1} />)}
    <h3 className="font-semibold pt-3">{i18n.t('Product FAQ')}</h3>
    {faq.map((item, i) => <div key={i} className="space-y-2 border-b border-border" ref={row => {
      if (row && addingQuestion.current && i === faq.length - 1) {
        row.querySelector('textarea')?.focus()
        addingQuestion.current = false
      }
    }}>
      {(['question', 'answer'] as const).map(key => <TextPair key={key} value={item[key]}
        label={key === 'question' ? i18n.t('Question {number}', { number: i + 1 }) : i18n.t('Answer {number}', { number: i + 1 })}
        onChange={value => onChange({ ...details, faq: faq.map((entry, j) => j === i ? { ...item, [key]: value } : entry) })} />)}
      <Button type="button" variant="ghost" className="min-h-11" onClick={() => onChange({ ...details, faq: faq.filter((_, j) => i !== j) })}>
        {i18n.t('Remove question {number}', { number: i + 1 })}
      </Button>
    </div>)}
    <Button type="button" variant="outline" disabled={faq.length >= 20}
      onClick={() => {
        addingQuestion.current = true
        onChange({ ...details, faq: [...faq, { question: {}, answer: {} }] })
      }}>{i18n.t('Add question')}</Button>
  </div>
}

export function PhotoFields({ files, onFiles, details = {}, onChange }: FieldsProps & {
  files: string[]; onFiles: (files: string[]) => void
}) {
  const { i18n } = useLingui()
  const moved = useRef<{ index: number; direction: 'up' | 'down' } | null>(null)
  function move(index: number, target: number) {
    const next = [...files]
    next.splice(target, 0, ...next.splice(index, 1))
    moved.current = { index: target, direction: target === 0 || (target > index && target < files.length - 1) ? 'down' : 'up' }
    onFiles(next)
  }
  function restoreFocus(button: HTMLButtonElement | null, index: number, direction: 'up' | 'down') {
    if (button && moved.current?.index === index && moved.current.direction === direction) {
      button.focus()
      moved.current = null
    }
  }
  return files.map((file, i) => <div key={`${file}:${i}`} className="grid sm:grid-cols-[9rem_1fr] gap-3 items-center mb-4">
    <div>
      <div className="size-24 [&_:is(picture,img)]:size-full [&_img]:object-contain"><ShopPhoto src={shopPhoto(file) ?? `/imgs/${file}`} size={160} /></div>
      <div className="flex">
        <Button type="button" className="size-11 grid place-items-center" variant="ghost" aria-label={`${i18n.t('Remove')} ${file}`}
          onClick={() => onFiles(files.filter((_, index) => index !== i))}><ShopIcon name="remove" /></Button>
        {files.length > 1 && <>
          <Button type="button" variant="ghost" className="size-11 grid place-items-center" disabled={i === 0}
            ref={button => restoreFocus(button, i, 'up')}
            aria-label={i18n.t('Move photo {number} up', { number: i + 1 })} onClick={() => move(i, i - 1)}>
            <span dir="ltr" className="-rotate-90"><ShopIcon name="arrow" /></span>
          </Button>
          <Button type="button" variant="ghost" className="size-11 grid place-items-center" disabled={i === files.length - 1}
            ref={button => restoreFocus(button, i, 'down')}
            aria-label={i18n.t('Move photo {number} down', { number: i + 1 })} onClick={() => move(i, i + 1)}>
            <span dir="ltr" className="rotate-90"><ShopIcon name="arrow" /></span>
          </Button>
        </>}
      </div>
    </div>
    <TextPair label={i18n.t('Alt text for photo {number}', { number: i + 1 })} value={details.alt?.[file]}
      onChange={value => onChange({ ...details, alt: { ...details.alt, [file]: value } })} />
  </div>)
}
