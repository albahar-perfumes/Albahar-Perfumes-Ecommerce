import { useContext } from 'react'
import { useLingui } from '@lingui/react'
import { useAuth } from '../../../contexts/AuthContext'
import { useLocale } from '../../../contexts/LocaleContext'
import { formatKWD } from '../../../lib/pricing'
import { shopImages } from '../../../lib/shopImages'
import { can } from '../../../lib/types'
import { rowLimit, type HomeReviews, type HomeRow, type HomepageItems } from '../../../lib/api/homepage'
import { Icon } from '../menu/MenuParts'
import { Choice } from './CampaignMedia'
import { InvalidField, keepFocus, useCatalogue } from './sections'

function Notice({ children }: { children: React.ReactNode }) {
  return <div className="he-warning" role="status"><Icon name="issue" /><div>{children}</div></div>
}

function LoadError({ message, retry }: { message: string; retry: () => void }) {
  const { i18n } = useLingui()
  return <p role="alert">{message} <button ref={keepFocus} type="button" className="he-text" onClick={retry}>{i18n.t('Retry')}</button></p>
}

function focusLater(...ids: string[]) {
  requestAnimationFrame(() => ids.map(id => document.getElementById(id)).find(node => node?.matches(':enabled'))?.focus())
}

export function RowFields({ value, change, items, retry }: {
  value: HomeRow; change: (value: HomeRow) => void; items?: HomepageItems['rows'][number]; retry?: () => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const invalid = useContext(InvalidField)
  const { data, error, refreshFailed, reload } = useCatalogue()
  const { source, ids, category, count } = value
  const [categories, products] = data ?? [[], []]
  const digits = (n: number) => n.toLocaleString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en')
  const full = ids.length >= rowLimit
  const catalogueFailed = source !== 'sale' && (!!error || refreshFailed)
  const countFailed = source !== 'chosen' && !!retry
  const failures = [
    ...catalogueFailed ? [i18n.t('Failed to load products')] : [],
    ...countFailed ? [source === 'sale' ? i18n.t('Could not load the number of products on Sale.') : i18n.t('Could not load the number of products in this category.')] : [],
  ]
  function move(from: number, by: number) {
    const next = [...ids]
    next.splice(from + by, 0, ...next.splice(from, 1))
    change({ ...value, ids: next })
    // At either end the pressed button is disabled, so focus its neighbour.
    const buttons = [`row-up-${ids[from]}`, `row-down-${ids[from]}`]
    focusLater(...by < 0 ? buttons : buttons.reverse())
  }
  function remove(index: number) {
    const next = ids.filter((_, i) => i !== index)
    change({ ...value, ids: next })
    focusLater(next.length ? `row-remove-${next[Math.min(index, next.length - 1)]}` : 'add-product')
  }
  return <section className="he-group">
    <h3>{i18n.t('Products to show')}</h3>
    <Choice label={i18n.t('Products to show')} options={[['chosen', i18n.t('Handpicked')], ['category', i18n.t('Category')], ['sale', i18n.t('On Sale')]]}
      value={source} select={source => change({ ...value, source })} />
    {failures.length > 0 && <LoadError message={failures.join('. ')} retry={() => { if (catalogueFailed) reload(); if (countFailed) retry() }} />}
    {source === 'chosen' && <>
      {data && ids.length > 0 && !ids.some(id => products.some(p => p.id === id)) && <Notice>{i18n.t('All products in this row were deleted. Add at least one product to show the row.')}</Notice>}
      <ol className="he-items">{ids.map((id, index) => {
        const product = products.find(p => p.id === id)
        const name = product?.[`name_${locale}`] ?? (data ? i18n.t('Deleted product at position {position}', { position: digits(index + 1) }) : error ? `${i18n.t('Product')} ${id}` : i18n.t('Loading...'))
        const image = product && shopImages(product.images)[0]
        return <li key={id}>
          <span className="he-thumb">{image ? <img src={image} alt="" loading="lazy" /> : <Icon name={data && !product ? 'issue' : 'header'} />}</span>
          <span><strong data-deleted={!product || undefined}>{name}</strong><small>{product ? product.in_stock ? <bdi dir="ltr">{formatKWD(product.price)}</bdi> : <b>{i18n.t('Sold Out')}</b>
            : data && <b>{i18n.t('Hidden from shoppers')}</b>}</small></span>
          <span className="he-item-tools">
            <button type="button" id={`row-up-${id}`} disabled={!index} aria-label={i18n.t('Move up: {name}', { name })} onClick={() => move(index, -1)}><Icon name="up" /></button>
            <button type="button" id={`row-down-${id}`} disabled={index === ids.length - 1} aria-label={i18n.t('Move down: {name}', { name })} onClick={() => move(index, 1)}><Icon name="down" /></button>
            <button type="button" id={`row-remove-${id}`} aria-label={i18n.t('Remove from row: {name}', { name })} onClick={() => remove(index)}><Icon name="remove" /></button>
          </span>
        </li>
      })}</ol>
      <label className="he-copy">{i18n.t('Add a product')} <small><bdi dir="ltr">{digits(ids.length)} / {digits(rowLimit)}</bdi></small>
        <select name="add-product" id="add-product" value="" disabled={!data || full} aria-invalid={invalid === 'add-product' || undefined}
          onChange={e => {
            change({ ...value, ids: [...ids, Number(e.target.value)] })
            if (ids.length + 1 >= rowLimit) focusLater(`row-remove-${e.target.value}`)
          }}>
          <option value="" disabled>{full ? i18n.t('Remove a product to add another') : i18n.t('Choose a product')}</option>
          {products.filter(p => !ids.includes(p.id)).map(p => <option key={p.id} value={p.id}>{p[`name_${locale}`]}</option>)}
        </select>
      </label>
    </>}
    {source === 'category' && <label className="he-copy">{i18n.t('Category')}
      <select name="category" value={categories.some(c => c.id === category) ? category! : ''} disabled={!data}
        aria-invalid={invalid === 'category' || undefined} onChange={e => change({ ...value, category: Number(e.target.value) })}>
        <option value="" disabled>{i18n.t('Choose a category')}</option>
        {categories.map(c => <option key={c.id} value={c.id}>{c[`name_${locale}`]}</option>)}
      </select>
    </label>}
    {source === 'category' && category !== null && data && (!categories.some(c => c.id === category)
      ? <Notice>{i18n.t('This category was deleted. Choose another one.')}</Notice>
      : items?.total === 0 && <Notice>{i18n.t('This category is empty. The row stays hidden until you add a product.')}</Notice>)}
    {source === 'sale' && items && (items.total ? <p>{i18n.t('{count, plural, one {{number} product is} other {{number} products are}} on Sale. The row updates automatically when a Sale starts or ends.', { count: items.total, number: digits(items.total) })}</p>
      : <Notice>{i18n.t('No products are on Sale. The row stays hidden until a Sale starts.')}</Notice>)}
    {source !== 'chosen' && <div className="he-setting"><span>{i18n.t('Show up to')}</span>
      <Choice label={i18n.t('Show up to')} options={[['4', digits(4)], ['8', digits(8)]]} value={count === 8 ? '8' : '4'} select={next => change({ ...value, count: next === '8' ? 8 : 4 })} />
    </div>}
    {source !== 'chosen' && <p>{i18n.t('The newest products appear first.')}</p>}
  </section>
}

export function ReviewFields({ value, change, approved, retry }: {
  value: HomeReviews; change: (value: HomeReviews) => void; approved?: number; retry?: () => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const digits = (n: number) => n.toLocaleString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en')
  const link = can(user, 'manage_reviews') &&
    <a className="he-text" href="/admin/reviews" target="_blank" rel="noopener">{i18n.t('All reviews')}</a>
  return <section className="he-group">
    <div className="he-setting"><span>{i18n.t('Show up to')}</span>
      <Choice label={i18n.t('Show up to')} options={[['3', digits(3)], ['6', digits(6)]]} value={value.count === 6 ? '6' : '3'} select={next => change({ ...value, count: next === '6' ? 6 : 3 })} />
    </div>
    {retry && <LoadError message={i18n.t('Could not load the number of approved written reviews.')} retry={retry} />}
    {approved === 0 ? <Notice>{i18n.t('This section stays hidden until a written review is approved. One letter or number is enough.')} {link}</Notice>
      : approved !== undefined && <div className="he-line">
        <p>{i18n.t('{count, plural, one {{number} approved review with text} other {{number} approved reviews with text}}. Reviews appear newest first.', { count: approved, number: digits(approved) })}</p>{link}
      </div>}
  </section>
}
