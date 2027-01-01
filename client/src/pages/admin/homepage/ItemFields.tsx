import { useContext, type ReactNode } from 'react'
import { useLingui } from '@lingui/react'
import { useAuth } from '../../../contexts/AuthContext'
import { useLocale } from '../../../contexts/LocaleContext'
import { formatKWD } from '../../../lib/pricing'
import { shopImages } from '../../../lib/shopImages'
import { can } from '../../../lib/types'
import { rowLimit, sectionBooks, type HomeBook, type HomeLibrary, type HomeReviews, type HomeRow, type HomepageItems } from '../../../lib/api/homepage'
import { ShopPhoto } from '../../../components/shop/ShopPhoto'
import { Icon } from '../menu/MenuParts'
import { Choice } from './CampaignMedia'
import { focusField, InvalidField, keepFocus, useCatalogue } from './sections'

function Notice({ children }: { children: ReactNode }) {
  return <div className="he-warning" role="status"><Icon name="issue" /><div>{children}</div></div>
}

function LoadError({ message, retry }: { message: string; retry: () => void }) {
  const { i18n } = useLingui()
  return <p role="alert">{message} <button ref={keepFocus} type="button" className="he-text" onClick={retry}>{i18n.t('Retry')}</button></p>
}

function focusLater(...ids: string[]) {
  requestAnimationFrame(() => ids.map(id => document.getElementById(id)).find(node => node?.matches(':enabled'))?.focus())
}

/** `name` tells an item apart in button labels. `title` replaces it on screen when `detail` already shows the difference. */
type Entry = { name: string; title?: string; missing: boolean; thumb: ReactNode; detail: ReactNode }

/** Handpicked products or books in the order staff choose. `field` names the select that adds one. */
function ChosenItems({ ids, change, choices, field, label, prompt, remove: removeLabel, entry }: {
  ids: number[]; change: (ids: number[]) => void; choices?: { id: number; name: string }[] | null; field: string; label: string
  prompt: (full: boolean) => string; remove: (name: string) => string; entry: (id: number, position: string) => Entry
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const invalid = useContext(InvalidField)
  const digits = (n: number) => n.toLocaleString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en')
  const full = ids.length >= rowLimit
  function move(from: number, by: number) {
    const next = [...ids]
    next.splice(from + by, 0, ...next.splice(from, 1))
    change(next)
    // At either end the pressed button is disabled, so focus its neighbour.
    const buttons = [`row-up-${ids[from]}`, `row-down-${ids[from]}`]
    focusLater(...by < 0 ? buttons : buttons.reverse())
  }
  function remove(index: number) {
    const next = ids.filter((_, i) => i !== index)
    change(next)
    if (next.length) focusLater(`row-remove-${next[Math.min(index, next.length - 1)]}`)
    else requestAnimationFrame(() => focusField(document.getElementById(field)))
  }
  return <>
    <ol className="he-items">{ids.map((id, index) => {
      const { name, title, missing, thumb, detail } = entry(id, digits(index + 1))
      return <li key={id}>
        <span className="he-thumb">{thumb}</span>
        <span><strong data-deleted={missing || undefined}>{title ?? name}</strong><small>{detail}</small></span>
        <span className="he-item-tools">
          <button type="button" id={`row-up-${id}`} disabled={!index} aria-label={i18n.t('Move up: {name}', { name })} onClick={() => move(index, -1)}><Icon name="up" /></button>
          <button type="button" id={`row-down-${id}`} disabled={index === ids.length - 1} aria-label={i18n.t('Move down: {name}', { name })} onClick={() => move(index, 1)}><Icon name="down" /></button>
          <button type="button" id={`row-remove-${id}`} aria-label={removeLabel(name)} onClick={() => remove(index)}><Icon name="remove" /></button>
        </span>
      </li>
    })}</ol>
    <label className="he-copy">{label} <small><bdi dir="ltr">{digits(ids.length)} / {digits(rowLimit)}</bdi></small>
      <select name={field} id={field} value="" disabled={!choices || full} aria-invalid={invalid === field || undefined}
        onChange={e => {
          change([...ids, Number(e.target.value)])
          if (ids.length + 1 >= rowLimit) focusLater(`row-remove-${e.target.value}`)
        }}>
        <option value="" disabled>{prompt(full)}</option>
        {choices?.filter(({ id }) => !ids.includes(id)).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  </>
}

function Limit({ count, select }: { count: 4 | 8; select: (count: 4 | 8) => void }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const digits = (n: number) => n.toLocaleString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en')
  return <div className="he-setting"><span>{i18n.t('Show up to')}</span>
    <Choice label={i18n.t('Show up to')} options={[['4', digits(4)], ['8', digits(8)]]} value={count === 8 ? '8' : '4'} select={next => select(next === '8' ? 8 : 4)} />
  </div>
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
  const catalogueFailed = source !== 'sale' && (!!error || refreshFailed)
  const countFailed = source !== 'chosen' && !!retry
  const failures = [
    ...catalogueFailed ? [i18n.t('Failed to load products')] : [],
    ...countFailed ? [source === 'sale' ? i18n.t('Could not load the number of products on Sale.') : i18n.t('Could not load the number of products in this category.')] : [],
  ]
  return <section className="he-group">
    <h3>{i18n.t('Products to show')}</h3>
    <Choice label={i18n.t('Products to show')} options={[['chosen', i18n.t('Handpicked')], ['category', i18n.t('Category')], ['sale', i18n.t('On Sale')]]}
      value={source} select={source => change({ ...value, source })} />
    {failures.length > 0 && <LoadError message={failures.join('. ')} retry={() => { if (catalogueFailed) reload(); if (countFailed) retry() }} />}
    {source === 'chosen' && <>
      {data && ids.length > 0 && !ids.some(id => products.some(p => p.id === id)) && <Notice>{i18n.t('All products in this row were deleted. Add at least one product to show the row.')}</Notice>}
      <ChosenItems ids={ids} change={ids => change({ ...value, ids })} field="add-product" choices={data && products.map(p => ({ id: p.id, name: p[`name_${locale}`] }))}
        remove={name => i18n.t('Remove from row: {name}', { name })}
        label={i18n.t('Add a product')} prompt={full => full ? i18n.t('Remove a product to add another') : i18n.t('Choose a product')}
        entry={(id, position) => {
          const product = products.find(p => p.id === id)
          const image = product && shopImages(product.images)[0]
          return {
            name: product?.[`name_${locale}`] ?? (data ? i18n.t('Deleted product at position {position}', { position }) : error ? `${i18n.t('Product')} ${id}` : i18n.t('Loading...')),
            missing: !product,
            thumb: image ? <ShopPhoto src={image} size={160} /> : <Icon name={data && !product ? 'issue' : 'header'} />,
            detail: product ? product.in_stock ? <bdi dir="ltr">{formatKWD(product.price)}</bdi> : <b>{i18n.t('Sold Out')}</b> : data && <b>{i18n.t('Hidden from shoppers')}</b>,
          }
        }} />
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
    {source !== 'chosen' && <Limit count={count} select={count => change({ ...value, count })} />}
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

/** `books` holds the published books only, so a chosen book that staff unpublished looks the same as a deleted one. */
export function BookFields({ value, change, books, retry }: {
  value: HomeLibrary; change: (value: HomeLibrary) => void; books?: HomeBook[]; retry?: () => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const { source, ids, count } = value
  const language = (book: HomeBook) => book.language === 'ar' ? i18n.t('In Arabic') : i18n.t('In English')
  // Books may share a title. Then the language tells them apart, or their address if that is the same too.
  const titles = new Map<string, number>(), editions = new Map<string, number>()
  const titled = books?.map(book => {
    const title = book[`title_${locale}`].trim().replace(/\s+/g, ' ')
    // One letter can be saved in two ways that look the same, such as É or E with an accent.
    const key = title.normalize('NFC'), edition = `${book.language}: ${key}`
    titles.set(key, (titles.get(key) ?? 0) + 1)
    editions.set(edition, (editions.get(edition) ?? 0) + 1)
    return { book, title, key, edition }
  })
  const shown = titled?.map(({ book, title, key, edition }) => {
    const slug = editions.get(edition)! > 1 ? book.slug : undefined
    return { id: book.id, book, title, slug, name: titles.get(key)! > 1 ? `${title} · ${slug ?? language(book)}` : title }
  })
  const link = can(user, 'manage_documents_and_library') &&
    <a className="he-text" href="/admin/library" target="_blank" rel="noopener">{i18n.t('Library books')}</a>
  return <section className="he-group">
    <h3>{i18n.t('Books to show')}</h3>
    <Choice label={i18n.t('Books to show')} options={[['chosen', i18n.t('Handpicked')], ['latest', i18n.t('Newest')]]}
      value={source} select={source => change({ ...value, source })} />
    {retry && <LoadError message={i18n.t('Could not load the library.')} retry={retry} />}
    {books && (!books.length ? <Notice>{i18n.t('No books are published. This section stays hidden until it includes a published book.')} {link}</Notice>
      : source === 'chosen' && ids.length > 0 && !sectionBooks(value, books).length &&
        <Notice>{i18n.t('None of the chosen books is published. Add a published book to show this section.')} {link}</Notice>)}
    {source === 'chosen' ? <ChosenItems ids={ids} change={ids => change({ ...value, ids })} field="add-book" choices={shown}
      remove={name => i18n.t('Remove from section: {name}', { name })}
      label={i18n.t('Add a book')} prompt={full => full ? i18n.t('Remove a book to add another') : i18n.t('Choose a book')}
      entry={(id, position) => {
        const { book, title, slug, name } = shown?.find(b => b.id === id) ?? {}
        return {
          name: name ?? (books ? i18n.t('Unpublished or deleted book at position {position}', { position }) : i18n.t('Book at position {position}', { position })),
          title,
          missing: !book,
          thumb: book?.cover ? <img src={`/imgs/${book.cover}?w=160`} alt="" loading="lazy" /> : <Icon name={books && !book ? 'issue' : 'header'} />,
          detail: book ? <>{language(book)}{slug && <> · <bdi dir="ltr">{slug}</bdi></>}</> : books && <b>{i18n.t('Hidden from shoppers')}</b>,
        }
      }} /> : <>
      <Limit count={count} select={count => change({ ...value, count })} />
      <p>{i18n.t('The books most recently added to the library appear first.')}</p>
    </>}
  </section>
}
