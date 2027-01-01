import { useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { getAdminStock } from '../../lib/api'
import { can, type Product } from '../../lib/types'
import { useAuth } from '../../contexts/AuthContext'
import { useLocale } from '../../contexts/LocaleContext'
import { useProductWrites } from '../../contexts/ProductWrites'
import { useAdminPage } from '../../hooks/useAdminFetch'
import { shopImages } from '../../lib/shopImages'
import { PageState } from '../../components/PageState'
import { AdminPagination } from '../../components/AdminPagination'
import { ShopPhoto } from '../../components/shop/ShopPhoto'
import { AdminHeading } from './AdminHeading'
import { AdminIcon } from './AdminIcon'
import { AdminSearch } from './AdminSearch'
import { SizeEditor } from './SizeEditor'
import { focusOnMount } from './focusOnMount'
import { UnsavedChanges } from './UnsavedChanges'
import { isUnsaved, sizesOf, type SizeDraft } from './sizeDraft'

type Drafts = Record<number, SizeDraft | undefined>

export default function AdminStock() {
  const { i18n } = useLingui()
  const { user } = useAuth()
  const { state } = useLocation()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? '', low = params.get('low') === '1'
  // Unsaved changes stay while staff search for another product.
  const [drafts, setDrafts] = useState<Drafts>({})
  function filter(name: 'q' | 'low', value: string) {
    setParams(current => {
      if (value) current.set(name, value)
      else current.delete(name)
      return current
    }, { replace: true, preventScrollReset: true })
  }
  return <div className="max-w-[55rem]">
    <AdminHeading title={i18n.t('Stock')}>
      {can(user, 'edit_products_and_stock') && <Link to="/admin/products/new" className="admin-button"><AdminIcon name="plus" size={18} />{i18n.t('Add Product')}</Link>}
    </AdminHeading>
    {state?.deleted && <p role="status" tabIndex={-1} ref={focusOnMount} className="pb-2 font-semibold text-success outline-none">{i18n.t('{name} deleted.', { name: state.deleted })}</p>}
    <AdminSearch label={i18n.t('Product name or SKU')} q={q} onSearch={text => filter('q', text)} />
    <div className="flex flex-wrap gap-2 py-2.5">
      {([[false, i18n.t('All products')], [true, i18n.t('Fewer than 5 bottles left')]] as const).map(([only, label]) =>
        <button key={label} type="button" className="admin-chip" aria-pressed={low === only} onClick={() => filter('low', only ? '1' : '')}>{label}</button>)}
    </div>
    <StockList key={`${low}${q}`} q={q} low={low} drafts={drafts} setDraft={(id, draft) => setDrafts(current => ({ ...current, [id]: draft }))} />
    <UnsavedChanges when={Object.values(drafts).some(draft => draft && isUnsaved(draft))} />
  </div>
}

function StockList({ q, low, drafts, setDraft }: {
  q: string; low: boolean; drafts: Drafts; setDraft: (id: number, draft?: SizeDraft) => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const writes = useProductWrites()
  const { data, response, loading, error, refresh, refreshFailed, pagination } = useAdminPage(
    async (page, signal) => ({ ...await getAdminStock(page, signal, q, low), revision: writes.revision }), '', String(writes.revision))
  const [open, setOpen] = useState<{ id: number; at: number }>()
  const [saved, setSaved] = useState('')

  function toggle(id: number, at: number) {
    setSaved('')
    // Without changes, open the product from the latest list.
    const draft = drafts[id]
    if (draft && !isUnsaved(draft)) setDraft(id)
    setOpen(open?.id === id ? undefined : { id, at })
  }

  // Staff can close a product, or hide it with a search, before its save fails.
  const failed = Object.values(drafts).flatMap(draft => draft?.problem && isUnsaved(draft) && (draft.product.id !== open?.id || loading || error) ? draft.product : [])
  // A save can move a product out of the filter. It stays listed while it is open or has a failed save.
  const missing = (product?: Product) => product && !data.some(({ id }) => id === product.id) ? [product] : []
  const products = [...failed.filter(({ id }) => id !== open?.id).flatMap(missing), ...data.toSpliced(open?.at ?? 0, 0, ...missing(open && drafts[open.id]?.product))]

  return <>
    {failed.length > 0 && <div role="alert" className="pb-2 text-destructive">{failed.map(product => <p key={product.id}>
      {i18n.t('Some changes to {name} were not saved. Open it to check.', { name: locale === 'ar' ? product.name_ar : product.name_en })}</p>)}</div>}
    <p role="status" className="not-empty:pb-2 font-semibold text-success">{saved}</p>
    {refreshFailed && <p role="alert" className="flex flex-wrap items-center gap-x-3 text-destructive">{i18n.t('Could not refresh the list.')}
      <button type="button" className="min-h-11 underline cursor-pointer" onClick={refresh}>{i18n.t('Retry')}</button></p>}
    <PageState loading={loading} error={error && i18n.t('Failed to load products')} empty={!products.length} emptyMessage={i18n.t('No products found')}>
      <ul className="border-t border-border divide-y divide-border">{products.map((listed, at) => {
        const { id } = listed, draft = drafts[id], expanded = open?.id === id
        const unsaved = !!draft && isUnsaved(draft)
        const product = draft && (expanded || unsaved) ? draft.product : listed
        // Until a write finishes and the list reloads, the row can show old quantities.
        const busy = !expanded && (writes.pending.has(id) || response?.revision !== writes.revision)
        const [photo] = shopImages(product.images)
        const name = locale === 'ar' ? product.name_ar : product.name_en
        return <li key={id} className={expanded ? 'admin-open' : undefined}>
          <h2><button type="button" className="flex items-center gap-2.5 w-full min-h-[4.375rem] py-2 text-start cursor-pointer disabled:opacity-60" disabled={busy} aria-expanded={expanded}
            onClick={() => toggle(id, at)}>
            <span className="w-[46px] h-[52px] shrink-0 bg-surface [&_:is(picture,img)]:size-full [&_img]:object-cover">{photo && <ShopPhoto src={photo} size={160} />}</span>
            <span className="flex-1 min-w-0">
              <span className="block font-semibold">{name}</span>
              <span className="flex flex-wrap gap-x-3 text-sm">
                {sizesOf(product).map(size => <span key={size.id} className={size.stock < 5 ? 'font-semibold text-destructive' : undefined}>
                  {(size.id ? locale === 'ar' ? size.name_ar : size.name_en : i18n.t('Stock'))}: <bdi>{size.stock}</bdi></span>)}
                {!expanded && unsaved && <span className="font-semibold text-primary-text">{i18n.t('Unsaved changes')}</span>}
              </span>
            </span>
            <AdminIcon name={expanded ? 'up' : 'down'} size={20} />
          </button></h2>
          {expanded && <SizeEditor draft={draft ?? { product, values: {} }} onChange={next => setDraft(id, next)}
            onSettled={saved => { if (saved) setSaved(i18n.t('{name} saved.', { name })); refresh() }}>
            {(can(user, 'edit_products_and_stock') || product.has_variants) && <Link to={`/admin/products/${id}`} className="admin-link">
              {can(user, 'edit_products_and_stock') ? i18n.t('Edit name, photos and description') : i18n.t('Change the default wholesale price')}</Link>}
          </SizeEditor>}
        </li>
      })}</ul>
    </PageState>
    <AdminPagination {...pagination} setPage={page => { setOpen(undefined); pagination.setPage(page) }} />
  </>
}
