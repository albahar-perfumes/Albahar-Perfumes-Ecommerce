import { useContext } from 'react'
import { useLingui } from '@lingui/react'
import { useLocale } from '../../../contexts/LocaleContext'
import { destinationPath } from '../../../../../server/lib/homepage'
import { houseScent, matchesChoice, questionLimit, type Bilingual, type HeroDestination, type WrittenSection } from '../../../lib/api/homepage'
import type { Language } from './CampaignMedia'
import { InvalidField, keepFocus, useCatalogue } from './sections'

function Destination({ value: d, change }: { value: HeroDestination; change: (value: HeroDestination) => void }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { data, error, reload } = useCatalogue()
  const selected = 'id' in d ? `${d.type}:${d.id}` : d.type
  function target(value: string) {
    const [type, id] = value.split(':')
    if (type === 'product') {
      const product = products.find(item => item.id === Number(id))!
      const { sku, name_ar, name_en } = product
      change({ type, id: product.id, choice: { sku, name_ar, name_en } })
    } else change(type === 'category' ? { type, id: Number(id) } : type === 'house' ? { type } : { type: 'all' })
  }
  const [categories, catalogue] = data ?? [[], []]
  const products = catalogue.filter(product => destinationPath(product.slug))
  const house = catalogue.find(product => product.sku === 'MUSK-SAFFRON')
  const showHouse = !house || products.includes(house)
  const missing = d.type === 'product' ? !products.some(item => item.id === d.id && matchesChoice(d.choice, item))
    : d.type === 'category' ? !categories.some(item => item.id === d.id) : d.type === 'house' && !showHouse
  return <div role="group" aria-label={i18n.t('Button destination')} tabIndex={-1}>
    <label className="he-copy">{i18n.t('Button destination')}
      <select name="destination" value={missing ? '' : selected} disabled={!data} onChange={e => target(e.target.value)}>
        {missing && <option disabled value="">{data ? i18n.t('Choose a new destination') : i18n.t('Loading...')}</option>}
        {showHouse && <option value="house">{i18n.t('Saffron Musk')}</option>}
        <option value="all">{i18n.t('All products')}</option>
        <optgroup label={i18n.t('Categories')}>
          {categories.map(item => <option key={item.id} value={`category:${item.id}`}>{item[`name_${locale}`]}</option>)}
        </optgroup>
        <optgroup label={i18n.t('Products')}>
          {products.map(item => <option key={item.id} value={`product:${item.id}`}>{item[`name_${locale}`]}</option>)}
        </optgroup>
      </select>
    </label>
    {error && <button ref={keepFocus} type="button" className="he-text" onClick={reload}>{i18n.t('Retry')}</button>}
  </div>
}

export function Pair({ name, label, value, limit, change, multiline, optional, counter }: {
  name: string; label: string; value: Bilingual; limit: number; multiline?: boolean; optional?: boolean; counter?: boolean
  change: (value: Bilingual) => void
}) {
  const { locale } = useLocale()
  const languages: Language[] = locale === 'ar' ? ['ar', 'en'] : ['en', 'ar']
  const invalid = useContext(InvalidField)
  const digits = (n: number) => n.toLocaleString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en')
  return <div className="he-pair">{languages.map(lang => {
    const props = {
      name: `${name}-${lang}`, lang, dir: lang === 'ar' ? 'rtl' : 'ltr', maxLength: limit, required: !optional,
      'aria-invalid': invalid === `${name}-${lang}` || undefined,
      value: value[lang], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change({ ...value, [lang]: e.target.value }),
    }
    return <label key={lang} className="he-copy">{label} · <bdi lang={lang}>{lang === 'ar' ? 'العربية' : 'English'}</bdi>
      {counter && <small aria-hidden="true"><bdi dir="ltr">{digits(value[lang].length)} / {digits(limit)}</bdi></small>}
      {multiline ? <textarea rows={3} {...props} /> : <input {...props} />}
    </label>
  })}</div>
}

export function CampaignCopy({ section, change }: { section: WrittenSection; change: (next: WrittenSection) => void }) {
  const { i18n } = useLingui()
  if (section.type === 'hero') {
    const h = section.content
    const caption = (field: 'title' | 'cta', label: string, limit: number) => <Pair name={field} label={label} limit={limit}
      value={{ ar: h.ar[field], en: h.en[field] }} change={value => change({ ...section, content: { ...h,
        ar: { ...h.ar, [field]: value.ar }, en: { ...h.en, [field]: value.en },
      } })} />
    const defaultText = h.text === undefined && h.destination.type === 'house' && !h.desk.poster ? houseScent : { ar: '', en: '' }
    return <>
      {caption('title', i18n.t('Title'), 40)}
      <Pair name="text" label={i18n.t('Desktop description')} limit={100} multiline optional value={h.text ?? defaultText}
        change={text => change({ ...section, content: { ...h, text: text.ar || text.en ? text : null } })} />
      {caption('cta', i18n.t('Button text'), 24)}
      <Destination value={h.destination} change={destination => change({ ...section, content: { ...h, destination } })} />
    </>
  }
  const heading = <Pair name="title" label={i18n.t('Title')} limit={100} value={section.content.title}
    change={title => { const next = structuredClone(section); next.content.title = title; change(next) }} />
  if (section.type === 'banner') {
    const b = section.content
    return <>{heading}
      <Pair name="cta" label={i18n.t('Button text')} limit={40} value={b.cta} change={cta => change({ ...section, content: { ...b, cta } })} />
      <Destination value={b.destination} change={destination => change({ ...section, content: { ...b, destination } })} />
    </>
  }
  if (section.type === 'text-image') return <>{heading}
    <Pair name="text" label={i18n.t('Text')} limit={2000} multiline value={section.content.text}
      change={text => change({ ...section, content: { ...section.content, text } })} />
  </>
  const { items } = section.content
  const update = (next: typeof items) => change({ ...section, content: { ...section.content, items: next } })
  return <>{heading}
    {items.map(({ question, answer }, i) => <div className="he-question" key={i}>
      <div className="he-line"><strong>{i18n.t('Question')} {i + 1}</strong>
        <button type="button" className="he-text" disabled={items.length === 1} onClick={() => {
          update(items.filter((_, j) => i !== j))
          requestAnimationFrame(() => document.getElementById('add-question')?.focus())
        }}>{i18n.t('Remove question')}</button>
      </div>
      <Pair name={`question-${i}`} label={i18n.t('Question')} value={question} limit={240}
        change={question => update(items.with(i, { question, answer }))} />
      {answer === 'returns' ? <div className="he-line">
        <p>{i18n.t('Uses the store return policy.')}</p>
        <button type="button" className="he-text" onClick={() => update(items.with(i, { question, answer: { ar: '', en: '' } }))}>{i18n.t('Write an answer')}</button>
      </div> : <Pair name={`answer-${i}`} label={i18n.t('Answer')} value={answer} limit={1000} multiline
        change={answer => update(items.with(i, { question, answer }))} />}
    </div>)}
    <button type="button" id="add-question" className="he-text" disabled={items.length >= questionLimit} onClick={() => {
      update([...items, { question: { ar: '', en: '' }, answer: { ar: '', en: '' } }])
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[name^="question-${items.length}-"]`)?.focus())
    }}>{i18n.t('Add question')}</button>
  </>
}
