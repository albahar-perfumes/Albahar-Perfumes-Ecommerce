import { useLingui } from '@lingui/react'
import { useLocale } from '../../../contexts/LocaleContext'
import { useAdminFetch } from '../../../hooks/useAdminFetch'
import { getCategories, getProducts } from '../../../lib/api/products'
import type { HomeHero, HeroDestination } from '../../../lib/api/homepage'
import { Choice, type Language } from './CampaignMedia'

export function CampaignCopy({ hero, change, language, select }: {
  hero: HomeHero; change: (hero: HomeHero) => void; language: Language; select: (language: Language) => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { data, error, reload } = useAdminFetch(signal => Promise.all([
    getCategories(signal), getProducts({ limit: '10000' }, signal),
  ]))
  const fields = [
    ['title', i18n.t('Title'), 40], ['cta', i18n.t('Button text'), 24], ['alt', i18n.t('Image description'), 160],
  ] as const
  const d = hero.destination
  const selected = 'id' in d ? `${d.type}:${d.id}` : d.type
  function target(value: string) {
    const [type, id] = value.split(':')
    const destination: HeroDestination = type === 'product' || type === 'category'
      ? { type, id: Number(id) } : type === 'house' ? { type } : { type: 'all' }
    change({ ...hero, destination })
  }
  const [categories, products] = data ?? [[], []]
  const missing = 'id' in d && !(d.type === 'category' ? categories : products).some(item => item.id === d.id)
  return <section className="he-group">
    <h2>{i18n.t('Caption and link')}</h2>
    <Choice options={[[ 'ar', 'العربية' ], [ 'en', 'English' ]]} value={language} select={select} />
    {fields.map(([field, label, limit]) => <label key={field} className="he-copy">{label}
      <input name={field} lang={language} dir={language === 'ar' ? 'rtl' : 'ltr'} required maxLength={limit}
        value={hero[language][field]} onChange={e => change({ ...hero, [language]: { ...hero[language], [field]: e.target.value } })} />
    </label>)}
    <label className="he-copy">{i18n.t('Button destination')}
      <select name="destination" value={selected} disabled={!data} onChange={e => target(e.target.value)}>
        {missing && <option disabled value={selected}>{data ? i18n.t('Choose a new destination') : i18n.t('Loading...')}</option>}
        <option value="house">{i18n.t('Saffron Musk')}</option>
        <option value="all">{i18n.t('All products')}</option>
        <optgroup label={i18n.t('Categories')}>
          {categories.map(item => <option key={item.id} value={`category:${item.id}`}>{item[`name_${locale}`]}</option>)}
        </optgroup>
        <optgroup label={i18n.t('Products')}>
          {products.map(item => <option key={item.id} value={`product:${item.id}`}>{item[`name_${locale}`]}</option>)}
        </optgroup>
      </select>
    </label>
    {error && <button type="button" className="he-text" onClick={reload}>{i18n.t('Retry')}</button>}
    <p>{i18n.t('Product links show the current price and size.')}</p>
  </section>
}
