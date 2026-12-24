import { useEffect, useState, useRef, Fragment } from 'react'
import { getAdminProductsWithTotal, createAdminProduct, updateAdminProduct, deleteAdminProduct, getCategories, uploadImages, getAdminProductVariants, createAdminVariant, updateAdminVariant, deleteAdminVariant } from '../../lib/api'
import { formatKWD } from '../../lib/pricing'
import { HttpError } from '../../lib/api/core'
import { parseImages } from '../../lib/parseImages'
import { useLocale } from '../../contexts/LocaleContext'
import { useAuth } from '../../contexts/AuthContext'
import { can } from '../../lib/types'
import { useProductWrites } from '../../contexts/ProductWrites'
import { useLingui } from '@lingui/react'
import { Seo } from '../../components/Seo'
import { PageState } from '../../components/PageState'
import { Input, Textarea } from '../../components/Input'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import type { Product, ProductDetails, Category, AdminVariant } from '../../lib/types'
import { ProductFields, PhotoFields } from './ProductFields'
import { ProductDocumentsEditor } from './documents/ProductDocumentsEditor'

const EMPTY_FORM = { sku: '', name_ar: '', name_en: '', description_ar: '', description_en: '', price: '0', wholesale_price: '', stock: '0', category_id: '', tags: '', concentration: '', volume: '', images: '', featured: false, meta_title_ar: '', meta_title_en: '', meta_description_ar: '', meta_description_en: '', details: {} as ProductDetails }

const EMPTY_VARIANT = { name_en: '', name_ar: '', sku: '', price: '', wholesale_price: '', stock: '0' }
const EDITABLE_FIELDS = Object.keys(EMPTY_FORM) as (keyof typeof EMPTY_FORM)[]

function revealConflict(alert: HTMLParagraphElement | null) {
  alert?.focus({ preventScroll: true })
  alert?.scrollIntoView({ block: 'center', behavior: 'instant' })
}

function invalidAmounts(price: number | undefined, stock: number | undefined, wholesale?: number | null) {
  return [price, wholesale].some(value => value != null && (!Number.isFinite(value) || value < 0)) ||
    (stock != null && (!Number.isSafeInteger(stock) || stock < 0))
}

export function AdminProducts() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const wholesale = can(user, 'edit_wholesale_prices')
  const catalogue = can(user, 'edit_products_and_stock')
  const columns = wholesale ? 8 : 7
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [revision, setRevision] = useState(0)
  const [editId, setEditId] = useState<number | null>(null)
  const [editData, setEditData] = useState<Partial<Product>>({})
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const editor = useRef<AbortController | null>(null)
  const originalProduct = useRef<Product>(undefined)
  useEffect(() => () => editor.current?.abort(), [])
  const [uploading, setUploading] = useState(false)
  const [uploadingEdit, setUploadingEdit] = useState(false)
  const createImages = useRef<HTMLInputElement>(null)
  const editImages = useRef<HTMLInputElement>(null)
  const writes = useProductWrites()
  const [loadedRevision, setLoadedRevision] = useState(writes.revision)
  const [creating, setCreating] = useState(false)
  const [uploadedFiles, setUploadedFiles] = useState<string[]>([])
  const createFiles = parseImages(form.images)
  const uploadedCount = uploadedFiles.filter(file => createFiles.includes(file)).length
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [showMoreEdit, setShowMoreEdit] = useState(false)
  const [variants, setVariants] = useState<AdminVariant[]>([])
  const [variantDrafts, setVariantDrafts] = useState<Record<number, { price: string; stock: string; wholesale_price: string }>>({})
  const [newVariant, setNewVariant] = useState(EMPTY_VARIANT)
  const [loadingVariants, setLoadingVariants] = useState(false)
  const savingVariant = editId !== null && writes.pending.get(editId) === 'variant'
  const savingEdit = editId !== null && writes.pending.get(editId) === 'product'
  const wholesaleInput = <Input aria-label={i18n.t('Wholesale Price')} className="min-w-32" disabled={savingEdit}
    type="number" min="0" step="0.001" value={editData.wholesale_price ?? ''}
    onChange={e => setEditData({ ...editData, wholesale_price: e.target.value ? Number(e.target.value) : null })} />
  const saveBlocked = savingEdit || uploadingEdit || loadingVariants || savingVariant
  const rowBusy = (id: number) => writes.pending.has(id) || loadedRevision !== writes.revision
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const PAGE_SIZE = 20

  function load() {
    setLoading(true)
    setError('')
    setRevision(n => n + 1)
  }

  useEffect(() => {
    const ac = new AbortController()
    Promise.all([
      getAdminProductsWithTotal(debouncedQ || undefined, page, PAGE_SIZE, ac.signal),
      getCategories(ac.signal),
    ]).then(([result, cats]) => {
      if (ac.signal.aborted) return
      const last = Math.max(1, Math.ceil(result.total / PAGE_SIZE))
      if (page > last) { setPage(last); return }
      setLoadError('')
      setLoadedRevision(writes.revision)
      setProducts(result.products)
      setTotal(result.total)
      setCategories(cats)
    }).catch((e) => {
      if (ac.signal.aborted || e?.name === 'AbortError') return
      setLoadError(i18n.t('Failed to load products'))
    }).finally(() => { if (!ac.signal.aborted) setLoading(false) })
    return () => ac.abort()
  }, [debouncedQ, page, revision, writes.revision, i18n])

  function changeEditor(product?: Product) {
    if (product && rowBusy(product.id)) return
    editor.current?.abort()
    editor.current = product ? new AbortController() : null
    originalProduct.current = product
    setError('')
    setEditId(product?.id ?? null)
    const draft: Partial<Product> = { ...product }
    if (product?.has_variants) delete draft.stock
    setEditData(draft)
    setShowMoreEdit(false)
    setVariants([])
    setVariantDrafts({})
    setNewVariant(EMPTY_VARIANT)
    setUploadingEdit(false)
    setLoadingVariants(false)
  }

  function loadVariants() {
    const signal = editor.current?.signal
    if (editId == null || !signal || signal.aborted) return
    setLoadingVariants(true)
    getAdminProductVariants(editId, signal).then((vs) => {
      if (signal.aborted) return
      if (vs.some(v => v.product_id !== editId)) throw new Error('Product mismatch')
      setVariants(vs)
      setVariantDrafts(current => Object.fromEntries(vs.map(v => {
        const previous = variants.find(old => old.id === v.id)
        const draft = current[v.id]
        const price = draft && previous && draft.price !== String(previous.price ?? '') ? draft.price : String(v.price ?? '')
        const stock = draft && previous && draft.stock !== String(previous.stock) ? draft.stock : String(v.stock)
        const wholesale_price = draft && previous && draft.wholesale_price !== String(previous.wholesale_price ?? '')
          ? draft.wholesale_price : String(v.wholesale_price ?? '')
        return [v.id, { price, stock, wholesale_price }]
      })))
      setProducts(current => current.map(p => p.id !== editId ? p : {
        ...p, has_variants: vs.length > 0, effective_stock: vs.length ? vs.reduce((n, v) => n + v.stock, 0) : p.stock,
      }))
      setEditData(current => ({ ...current, has_variants: vs.length > 0, stock: vs.length ? undefined : current.stock ?? products.find(p => p.id === editId)?.stock }))
    }).catch(() => {
      if (!signal.aborted) setError(i18n.t('Failed to load variants'))
    }).finally(() => { if (!signal.aborted) setLoadingVariants(false) })
  }

  function toggleDetails() {
    if (!showMoreEdit && !loadingVariants && !savingVariant) loadVariants()
    setShowMoreEdit(!showMoreEdit)
  }

  async function mutateVariant(write: () => Promise<unknown>, fallback: string, added = false) {
    const signal = editor.current?.signal
    if (editId === null || !signal || signal.aborted || savingVariant || loadingVariants || savingEdit) return
    writes.start(editId, 'variant')
    setError('')
    try {
      await write()
      if (signal.aborted) return
      if (added) setNewVariant(EMPTY_VARIANT)
      loadVariants()
    } catch (e) {
      if (!signal.aborted) setError(e instanceof Error ? e.message : fallback)
    } finally {
      writes.finish(editId, signal.aborted)
    }
  }

  function saveVariant(v: AdminVariant) {
    const draft = variantDrafts[v.id]
    if (!draft || v.product_id !== editId) return
    if (invalidAmounts(Number(draft.price), Number(draft.stock), Number(draft.wholesale_price))) return setError(i18n.t('Enter non-negative prices and whole stock quantities.'))
    const changes = {
      price: !catalogue || draft.price === String(v.price ?? '') ? undefined : draft.price === '' ? null : Number(draft.price),
      stock: !catalogue || draft.stock === String(v.stock) ? undefined : Number(draft.stock),
      wholesale_price: !wholesale || draft.wholesale_price === String(v.wholesale_price ?? '') ? undefined : draft.wholesale_price === '' ? null : Number(draft.wholesale_price),
    }
    if (Object.values(changes).every(value => value === undefined)) return
    void mutateVariant(() => updateAdminVariant(v.id, changes), i18n.t('Update failed'))
  }

  function removeVariant(v: AdminVariant) {
    if (v.product_id !== editId) return
    void mutateVariant(() => deleteAdminVariant(v.id), i18n.t('Delete failed'))
  }

  function addVariant() {
    if (editId == null) return
    if (!newVariant.name_en.trim() || !newVariant.sku.trim()) {
      setError(i18n.t('Variant name (EN) and SKU are required'))
      return
    }
    if (invalidAmounts(Number(newVariant.price), Number(newVariant.stock), Number(newVariant.wholesale_price))) return setError(i18n.t('Enter non-negative prices and whole stock quantities.'))
    void mutateVariant(() => createAdminVariant(editId, {
      name_en: newVariant.name_en,
      name_ar: newVariant.name_ar || newVariant.name_en,
      sku: newVariant.sku,
      price: newVariant.price === '' ? undefined : Number(newVariant.price),
      wholesale_price: wholesale && newVariant.wholesale_price ? Number(newVariant.wholesale_price) : undefined,
      stock: Number(newVariant.stock || 0),
    }), i18n.t('Creation failed'), true)
  }

  useEffect(() => {
    if (q === debouncedQ) return
    const timer = setTimeout(() => { setPage(1); setLoading(true); setDebouncedQ(q) }, 300)
    return () => clearTimeout(timer)
  }, [q, debouncedQ])

  async function saveEdit() {
    const signal = editor.current?.signal
    if (editId == null || !signal || signal.aborted || saveBlocked) return
    if (invalidAmounts(editData.price, editData.stock, editData.wholesale_price)) return setError(i18n.t('Enter non-negative prices and whole stock quantities.'))
    setError('')
    // A search refresh replaces the list and its details objects while the draft stays open.
    const original = originalProduct.current
    if (!original || original.id !== editId) return
    const changes = Object.fromEntries(EDITABLE_FIELDS
      .filter(key => editData[key] !== undefined && editData[key] !== original[key])
      .map(key => [key, editData[key]]))
    if (!Object.keys(changes).length) { changeEditor(); return }
    if ('details' in changes || 'images' in changes) changes.details_version = original.details_version
    writes.start(editId, 'product')
    try {
      const saved = await updateAdminProduct(editId, changes)
      if (signal.aborted) return
      setProducts(current => current.map(p => p.id === editId ? { ...p, ...saved } : p))
      changeEditor()
    } catch (e) {
      if (signal.aborted) return
      if (e instanceof HttpError && e.status === 409 && e.message === 'Product details changed') {
        setError('details-conflict')
      } else setError(e instanceof Error ? e.message : i18n.t('Update failed'))
    } finally {
      writes.finish(editId, signal.aborted)
    }
  }

  function confirmDelete(id: number) {
    setConfirmDeleteId(id)
  }

  function createProduct() {
    if (creating || uploading) return
    if (!form.sku || !form.name_ar || !form.name_en) {
      setError(i18n.t('SKU, Name (EN), and Name (AR) are required'))
      return
    }
    setError('')
    if (invalidAmounts(Number(form.price), Number(form.stock), Number(form.wholesale_price))) return setError(i18n.t('Enter non-negative prices and whole stock quantities.'))
    const body: Record<string, unknown> = {
      sku: form.sku,
      name_ar: form.name_ar,
      name_en: form.name_en,
      description_ar: form.description_ar,
      description_en: form.description_en,
      details: form.details,
      price: Number(form.price),
      stock: Number(form.stock),
      featured: form.featured ? 1 : 0,
    }
    if (form.category_id) body.category_id = Number(form.category_id)
    if (form.tags) body.tags = form.tags
    if (form.concentration) body.concentration = form.concentration
    if (form.volume) body.volume = form.volume
    if (createFiles.length) body.images = createFiles
    if (form.wholesale_price) body.wholesale_price = Number(form.wholesale_price)
    if (form.meta_title_ar) body.meta_title_ar = form.meta_title_ar
    if (form.meta_title_en) body.meta_title_en = form.meta_title_en
    if (form.meta_description_ar) body.meta_description_ar = form.meta_description_ar
    if (form.meta_description_en) body.meta_description_en = form.meta_description_en
    setCreating(true)
    createAdminProduct(body as Partial<Product>).then(() => {
      setShowForm(false)
      setForm(EMPTY_FORM)
      setUploadedFiles([])
      setError('')
      load()
    }).catch((e) => setError(e instanceof Error ? e.message : (i18n.t('Creation failed'))))
      .finally(() => setCreating(false))
  }

  function sizeWholesale(v: AdminVariant) {
    return <label className="flex items-center gap-2">{i18n.t('Wholesale Price')}
      <Input type="number" min="0" step="0.001" className="max-w-32" placeholder={String(editData.wholesale_price ?? v.price ?? editData.price ?? '')}
        value={variantDrafts[v.id]?.wholesale_price ?? ''} onChange={e => setVariantDrafts({ ...variantDrafts, [v.id]: { ...variantDrafts[v.id], wholesale_price: e.target.value } })} />
    </label>
  }

  async function handleUpload(files: FileList | null) {
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      const names = await uploadImages(files)
      setForm(current => ({ ...current, images: [...parseImages(current.images), ...names].join(', ') }))
      setUploadedFiles(current => [...current, ...names])
    } catch (e) {
      setError(e instanceof Error ? e.message : (i18n.t('Upload failed')))
    } finally {
      setUploading(false)
    }
  }

  return (
    <div>
      <Seo title={i18n.t('Manage Products')} />
      <div className="flex flex-wrap gap-2 items-center justify-between mb-6">
        <h1 className="text-2xl font-semibold">{i18n.t('Products')}</h1>
        {catalogue && <Button disabled={creating || uploading} onClick={() => { setShowForm(!showForm); setUploadedFiles([]); setForm(EMPTY_FORM); setError('') }}>{showForm ? i18n.t('Cancel') : i18n.t('Add Product')}</Button>}
      </div>

      {error && error !== 'details-conflict' && <p role="alert" className="mb-4 text-sm text-destructive bg-error-subtle px-3 py-2 rounded-lg">{error}</p>}

      {catalogue && showForm && (
        <fieldset disabled={creating} className="min-w-0 p-4 mb-6 rounded-xl border border-neutral-border space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            <Input type="text" placeholder={i18n.t('SKU *')} value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
            <Input type="text" placeholder={i18n.t('Name (EN) *')} value={form.name_en} onChange={(e) => setForm({ ...form, name_en: e.target.value })} />
            <Input type="text" placeholder={i18n.t('Name (AR) *')} value={form.name_ar} onChange={(e) => setForm({ ...form, name_ar: e.target.value })} />
            <Textarea placeholder={i18n.t('Description (EN)')} value={form.description_en} onChange={(e) => setForm({ ...form, description_en: e.target.value })} className="min-h-[96px] resize-y" />
            <Textarea placeholder={i18n.t('Description (AR)')} value={form.description_ar} onChange={(e) => setForm({ ...form, description_ar: e.target.value })} className="min-h-[96px] resize-y" />
            <Input type="number" placeholder={i18n.t('Price')} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
            {wholesale && <Input type="number" placeholder={i18n.t('Wholesale Price')} value={form.wholesale_price} onChange={(e) => setForm({ ...form, wholesale_price: e.target.value })} />}
            <Input type="number" placeholder={i18n.t('Stock')} value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
            <select aria-label={i18n.t('Category')} value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} className="px-3 py-2 rounded-lg border border-neutral-border bg-white dark:bg-surface-raised text-sm">
              <option value="">{i18n.t('No category')}</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{locale === 'ar' ? c.name_ar : c.name_en}</option>)}
            </select>
            <Input type="text" placeholder={i18n.t('Tags (comma-separated)')} value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} />
            <Input type="text" placeholder={i18n.t('Concentration')} value={form.concentration} onChange={(e) => setForm({ ...form, concentration: e.target.value })} />
            <Input type="text" placeholder={i18n.t('Volume')} value={form.volume} onChange={(e) => setForm({ ...form, volume: e.target.value })} />
            <Input type="text" placeholder={i18n.t('Images (comma-separated filenames)')} value={form.images} onChange={(e) => setForm({ ...form, images: e.target.value })} />
            <div className="flex items-center gap-2">
              <button type="button" disabled={uploading} onClick={() => createImages.current?.click()} className="text-sm cursor-pointer px-3 py-2 rounded-md border border-border bg-bg hover:bg-surface transition-colors">
                {uploading ? (i18n.t('Uploading...')) : (i18n.t('Upload Images'))}
              </button>
              <input ref={createImages} type="file" disabled={uploading} multiple accept="image/*" hidden onChange={(e) => { void handleUpload(e.target.files); e.target.value = '' }} />
              {uploadedCount > 0 && <span className="text-xs text-success">{uploadedCount} {i18n.t('uploaded')}</span>}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} />
              {i18n.t('Featured')}
            </label>
          </div>
          <PhotoFields files={createFiles} details={form.details} onChange={details => setForm({ ...form, details })}
            onFiles={files => setForm({ ...form, images: files.join(', ') })} />
          <ProductFields details={form.details} onChange={details => setForm({ ...form, details })} />
          <details className="text-sm">
            <summary className="text-primary cursor-pointer py-1">{i18n.t('SEO Fields (optional)')}</summary>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2 pt-2 border-t border-neutral-subtle">
              <Input type="text" placeholder={i18n.t('Meta Title (EN)')} value={form.meta_title_en} onChange={(e) => setForm({ ...form, meta_title_en: e.target.value })} />
              <Input type="text" placeholder={i18n.t('Meta Title (AR)')} value={form.meta_title_ar} onChange={(e) => setForm({ ...form, meta_title_ar: e.target.value })} />
              <Input type="text" placeholder={i18n.t('Meta Description (EN)')} value={form.meta_description_en} onChange={(e) => setForm({ ...form, meta_description_en: e.target.value })} />
              <Input type="text" placeholder={i18n.t('Meta Description (AR)')} value={form.meta_description_ar} onChange={(e) => setForm({ ...form, meta_description_ar: e.target.value })} />
            </div>
          </details>
          <Button onClick={createProduct} disabled={creating || uploading}>{i18n.t('Create Product')}</Button>
        </fieldset>
      )}

      <div className="mb-4 max-w-xs">
        <Input type="text" placeholder={i18n.t('Search products...')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <PageState loading={loading} error={loadError} empty={!loading && !loadError && products.length === 0} emptyMessage={i18n.t('No products found')}>
        <div className="overflow-x-auto @container">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-neutral-border text-start">
              <th className="pb-2 font-semibold">{i18n.t('SKU')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Name (EN)')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Name (AR)')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Price')}</th>
              {wholesale && <th className="pb-2 font-semibold">{i18n.t('Wholesale')}</th>}
              <th className="pb-2 font-semibold">{i18n.t('Stock')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Featured')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              catalogue && editId === p.id ? (
                <Fragment key={p.id}>
                  <tr className="border-b border-neutral-subtle [&_input:not([type=checkbox])]:min-w-[8rem] [&_input[type=text]]:min-w-[10rem]">
                    <td className="py-2"><Input aria-label={i18n.t('SKU')} disabled={savingEdit} type="text" value={editData.sku || ''} onChange={(e) => setEditData({ ...editData, sku: e.target.value })} /></td>
                    <td className="py-2"><Input aria-label={i18n.t('Name (EN)')} disabled={savingEdit} type="text" value={editData.name_en || ''} onChange={(e) => setEditData({ ...editData, name_en: e.target.value })} /></td>
                    <td className="py-2"><Input aria-label={i18n.t('Name (AR)')} disabled={savingEdit} type="text" value={editData.name_ar || ''} onChange={(e) => setEditData({ ...editData, name_ar: e.target.value })} /></td>
                    <td className="py-2"><Input aria-label={i18n.t('Price')} disabled={savingEdit} type="number" min="0" step="0.001" value={editData.price ?? ''} onChange={(e) => setEditData({ ...editData, price: Number(e.target.value) })} /></td>
                    {wholesale && <td className="py-2">{wholesaleInput}</td>}
                    <td className="py-2">
                      {editData.has_variants
                        ? <span className="text-xs text-ink-dim">{i18n.t('Managed per size')}</span>
                        : <Input aria-label={i18n.t('Stock')} disabled={savingEdit} type="number" min="0" step="1" value={editData.stock ?? ''} onChange={(e) => setEditData({ ...editData, stock: Number(e.target.value) })} />}
                    </td>
                    <td className="py-2">
                      <input aria-label={i18n.t('Featured')} disabled={savingEdit} type="checkbox" checked={!!editData.featured} onChange={(e) => setEditData({ ...editData, featured: e.target.checked ? 1 : 0 })} />
                    </td>
                    <td className="py-2 flex gap-2 whitespace-nowrap">
                      <Button onClick={saveEdit} disabled={saveBlocked}>{i18n.t('Save')}</Button>
                      <Button onClick={() => changeEditor()} variant="ghost">{i18n.t('Cancel')}</Button>
                      <Button onClick={toggleDetails} disabled={savingEdit} variant="ghost">{showMoreEdit ? i18n.t('Show less') : i18n.t('Show more')}</Button>
                    </td>
                  </tr>
                  {error === 'details-conflict' && <tr><td colSpan={columns} className="p-2">
                    <p role="alert" tabIndex={-1} ref={revealConflict} className="sticky start-2 w-[calc(100cqi-1rem)] scroll-mb-[72px] text-destructive bg-error-subtle px-1 py-2 leading-snug">
                      {i18n.t('This product changed. Copy your changes, then reload the page.')}
                    </p>
                  </td></tr>}
                  {showMoreEdit && (
                    <>
                      <tr className="border-b border-neutral-subtle">
                        <td colSpan={columns} className="py-3 px-2">
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <label className="block text-xs font-medium mb-1">{i18n.t('Description (EN)')}</label>
                              <Textarea aria-label={i18n.t('Description (EN)')} disabled={savingEdit} value={editData.description_en || ''} onChange={(e) => setEditData({ ...editData, description_en: e.target.value })} className="min-h-[120px] resize-y" />
                            </div>
                            <div>
                              <label className="block text-xs font-medium mb-1">{i18n.t('Description (AR)')}</label>
                              <Textarea aria-label={i18n.t('Description (AR)')} disabled={savingEdit} value={editData.description_ar || ''} onChange={(e) => setEditData({ ...editData, description_ar: e.target.value })} className="min-h-[120px] resize-y" />
                            </div>
                          </div>
                        </td>
                      </tr>
                      <tr className="border-b border-neutral-subtle">
                        <td colSpan={columns} className="py-3 px-2">
                          <label className="block text-xs font-medium mb-2">{i18n.t('Images')}</label>
                          <fieldset disabled={savingEdit} className="sticky start-2 min-w-0 w-[calc(100cqi-1rem)] mb-3">
                            <PhotoFields files={parseImages(editData.images)} details={editData.details}
                              onChange={details => setEditData({ ...editData, details })}
                              onFiles={files => setEditData({ ...editData, images: JSON.stringify(files) })} />
                            <button type="button" aria-label={i18n.t('Upload Images')} disabled={savingEdit || uploadingEdit}
                              onClick={() => editImages.current?.click()}
                              className="w-24 h-24 rounded-lg border-2 border-dashed border-border flex items-center justify-center cursor-pointer hover:border-primary transition-colors">
                              <span className="text-ink-dim">{uploadingEdit ? i18n.t('Uploading...') : '+'}</span>
                            </button>
                              <input
                                ref={editImages}
                                type="file"
                                disabled={savingEdit || uploadingEdit}
                                multiple
                                accept="image/*"
                                hidden
                                onChange={async (e) => {
                                  if (!e.target.files || e.target.files.length === 0) return
                                  const signal = editor.current?.signal
                                  if (!signal || signal.aborted || savingEdit || uploadingEdit) return
                                  setUploadingEdit(true)
                                  setError('')
                                  const files = Array.from(e.target.files)
                                  e.target.value = ''
                                  try {
                                    const names = await uploadImages(files, signal)
                                    if (!signal.aborted) setEditData(current => ({ ...current, images: JSON.stringify([...parseImages(current.images), ...names]) }))
                                  } catch (err) {
                                    if (!signal.aborted) setError(err instanceof Error ? err.message : i18n.t('Upload failed'))
                                  } finally {
                                    if (!signal.aborted) setUploadingEdit(false)
                                  }
                                }}
                              />
                          </fieldset>
                          <fieldset disabled={savingEdit} className="sticky start-2 min-w-0 w-[calc(100cqi-1rem)] border-t border-border pt-4">
                            <ProductFields details={editData.details} onChange={details => setEditData({ ...editData, details })} />
                          </fieldset>
                        </td>
                      </tr>
                      {can(user, 'manage_documents_and_library') && <tr className="border-b border-neutral-subtle">
                        <td colSpan={columns} className="py-3 px-2">
                          <div className="sticky start-2 w-[calc(100cqi-1rem)]">
                            <ProductDocumentsEditor product={p.id} name={locale === 'ar' ? p.name_ar : p.name_en} />
                          </div>
                        </td>
                      </tr>}
                      <tr className="border-b border-neutral-subtle">
                        <td colSpan={columns} className="py-3 px-2">
                          <label className="block text-xs font-medium mb-2">{i18n.t('Extra Fields')}</label>
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                            <div>
                              <label className="block text-xs text-ink-dim mb-1">{i18n.t('Category')}</label>
                              <select aria-label={i18n.t('Category')} disabled={savingEdit} value={editData.category_id ?? ''} onChange={(e) => setEditData({ ...editData, category_id: e.target.value ? Number(e.target.value) : null })}
                                className="w-full border border-border rounded-sm px-[14px] py-[10px] bg-bg text-ink focus:outline-none focus:border-primary">
                                <option value="">{i18n.t('No category')}</option>
                                {categories.map((c) => <option key={c.id} value={c.id}>{locale === 'ar' ? c.name_ar : c.name_en}</option>)}
                              </select>
                            </div>
                            <div>
                              <label className="block text-xs text-ink-dim mb-1">{i18n.t('Tags')}</label>
                              <Input aria-label={i18n.t('Tags')} disabled={savingEdit} type="text" value={editData.tags ?? ''} onChange={(e) => setEditData({ ...editData, tags: e.target.value })} />
                            </div>
                            <div>
                              <label className="block text-xs text-ink-dim mb-1">{i18n.t('Concentration')}</label>
                              <Input aria-label={i18n.t('Concentration')} disabled={savingEdit} type="text" value={editData.concentration || ''} onChange={(e) => setEditData({ ...editData, concentration: e.target.value })} />
                            </div>
                            <div>
                              <label className="block text-xs text-ink-dim mb-1">{i18n.t('Volume')}</label>
                              <Input aria-label={i18n.t('Volume')} disabled={savingEdit} type="text" value={editData.volume || ''} onChange={(e) => setEditData({ ...editData, volume: e.target.value })} />
                            </div>
                          </div>
                        </td>
                      </tr>
                      <tr className="border-b border-neutral-subtle">
                        <td colSpan={columns} className="py-3 px-2">
                          <label className="block text-xs font-medium mb-2">{i18n.t('Variants')}</label>
                          <fieldset disabled={savingEdit || loadingVariants || savingVariant}>
                          {variants.length === 0 && <p className="text-xs text-ink-dim mb-2">{loadingVariants ? i18n.t('Loading...') : i18n.t('No variants')}</p>}
                          <div className="space-y-2">
                            {variants.map((v) => (
                              <div key={v.id} className="flex flex-wrap items-center gap-2">
                                <span className="text-xs w-32 truncate" title={v.name_en}>{locale === 'ar' ? v.name_ar : v.name_en}</span>
                                <span className="font-mono text-xs text-ink-dim w-32 truncate" title={v.sku}>{v.sku}</span>
                                <Input type="number" className="max-w-24" placeholder={i18n.t('Price')} value={variantDrafts[v.id]?.price ?? ''} onChange={(e) => setVariantDrafts({ ...variantDrafts, [v.id]: { ...variantDrafts[v.id], price: e.target.value } })} />
                                <Input type="number" className="max-w-20" placeholder={i18n.t('Stock')} value={variantDrafts[v.id]?.stock ?? ''} onChange={(e) => setVariantDrafts({ ...variantDrafts, [v.id]: { ...variantDrafts[v.id], stock: e.target.value } })} />
                                {wholesale && sizeWholesale(v)}
                                <Button variant="ghost" onClick={() => saveVariant(v)}>{i18n.t('Save')}</Button>
                                <Button variant="ghost" onClick={() => removeVariant(v)}>{i18n.t('Delete')}</Button>
                              </div>
                            ))}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-neutral-subtle">
                            <Input type="text" className="w-36" placeholder={i18n.t('Variant name (EN)')} value={newVariant.name_en} onChange={(e) => setNewVariant({ ...newVariant, name_en: e.target.value })} />
                            <Input type="text" className="w-36" placeholder={i18n.t('Variant name (AR)')} value={newVariant.name_ar} onChange={(e) => setNewVariant({ ...newVariant, name_ar: e.target.value })} />
                            <Input type="text" className="w-36" placeholder={i18n.t('SKU')} value={newVariant.sku} onChange={(e) => setNewVariant({ ...newVariant, sku: e.target.value })} />
                            <Input type="number" className="w-24" placeholder={i18n.t('Price')} value={newVariant.price} onChange={(e) => setNewVariant({ ...newVariant, price: e.target.value })} />
                            {wholesale && <Input type="number" min="0" step="0.001" className="max-w-36" placeholder={i18n.t('Wholesale Price')} value={newVariant.wholesale_price} onChange={e => setNewVariant({ ...newVariant, wholesale_price: e.target.value })} />}
                            <Input type="number" className="w-20" placeholder={i18n.t('Stock')} value={newVariant.stock} onChange={(e) => setNewVariant({ ...newVariant, stock: e.target.value })} />
                            <Button variant="ghost" onClick={addVariant}>{i18n.t('Add Variant')}</Button>
                          </div>
                          </fieldset>
                        </td>
                      </tr>
                      <tr className="border-b border-neutral-subtle">
                        <td colSpan={columns} className="py-3 px-2">
                          <label className="block text-xs font-medium mb-2">{i18n.t('SEO Fields')}</label>
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs text-ink-dim mb-1">{i18n.t('Meta Title (EN)')}</label>
                              <Input aria-label={i18n.t('Meta Title (EN)')} disabled={savingEdit} type="text" value={editData.meta_title_en || ''} onChange={(e) => setEditData({ ...editData, meta_title_en: e.target.value })} />
                            </div>
                            <div>
                              <label className="block text-xs text-ink-dim mb-1">{i18n.t('Meta Title (AR)')}</label>
                              <Input aria-label={i18n.t('Meta Title (AR)')} disabled={savingEdit} type="text" value={editData.meta_title_ar || ''} onChange={(e) => setEditData({ ...editData, meta_title_ar: e.target.value })} />
                            </div>
                            <div>
                              <label className="block text-xs text-ink-dim mb-1">{i18n.t('Meta Description (EN)')}</label>
                              <Input aria-label={i18n.t('Meta Description (EN)')} disabled={savingEdit} type="text" value={editData.meta_description_en || ''} onChange={(e) => setEditData({ ...editData, meta_description_en: e.target.value })} />
                            </div>
                            <div>
                              <label className="block text-xs text-ink-dim mb-1">{i18n.t('Meta Description (AR)')}</label>
                              <Input aria-label={i18n.t('Meta Description (AR)')} disabled={savingEdit} type="text" value={editData.meta_description_ar || ''} onChange={(e) => setEditData({ ...editData, meta_description_ar: e.target.value })} />
                            </div>
                          </div>
                        </td>
                      </tr>
                    </>
                   )}
                </Fragment>
              ) : (
                <Fragment key={p.id}>
                <tr className="border-b border-border hover:bg-surface transition-colors">
                  <td className="py-2 font-mono text-xs">{p.sku}</td>
                  <td className="py-2">{p.name_en}</td>
                  <td className="py-2">{p.name_ar}</td>
                  <td className="py-2">{formatKWD(p.price)}</td>
                  {wholesale && <td className="py-2">{editId === p.id
                    ? wholesaleInput
                    : p.wholesale_price != null ? formatKWD(p.wholesale_price) : '—'}</td>}
                  <td className="py-2">{p.effective_stock ?? p.stock}</td>
                  <td className="py-2">{p.featured ? '✓' : ''}</td>
                  <td className="py-2 flex gap-2">
                    {editId === p.id ? <>
                      <Button onClick={saveEdit} disabled={saveBlocked}>{i18n.t('Save')}</Button>
                      <Button onClick={() => changeEditor()} variant="ghost">{i18n.t('Cancel')}</Button>
                      {p.has_variants && <Button className="min-h-11" onClick={toggleDetails} variant="ghost">{showMoreEdit ? i18n.t('Show less') : i18n.t('Show more')}</Button>}
                    </> : <Button onClick={() => changeEditor(p)} disabled={rowBusy(p.id)} variant="ghost">{i18n.t('Edit')}</Button>}
                    {catalogue && <Button onClick={() => confirmDelete(p.id)} disabled={rowBusy(p.id)} variant="ghost">{i18n.t('Delete')}</Button>}
                  </td>
                </tr>
                {editId === p.id && wholesale && showMoreEdit && <tr><td colSpan={columns}>
                  <fieldset disabled={saveBlocked} className="space-y-3 py-3">
                    {variants.map(v => <div key={v.id} className="flex items-center gap-4">
                      <bdi>{locale === 'ar' ? v.name_ar : v.name_en}</bdi>{sizeWholesale(v)}
                      <Button variant="ghost" className="min-h-11 min-w-11" onClick={() => saveVariant(v)}>{i18n.t('Save')}</Button>
                    </div>)}
                  </fieldset>
                </td></tr>}
                </Fragment>
              )
            ))}
          </tbody>
        </table>
      </div>
      </PageState>
      {confirmDeleteId != null && (
        <ConfirmDialog
          message={i18n.t('Delete this product?')}
          onConfirm={() => {
            deleteAdminProduct(confirmDeleteId).then(load).catch((e) => setError(e instanceof Error ? e.message : (i18n.t('Delete failed'))))
            setConfirmDeleteId(null)
          }}
          onCancel={() => setConfirmDeleteId(null)}
        />
      )}

      {total > PAGE_SIZE && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-4">
          <Button onClick={() => { setLoading(true); setPage(p => p - 1) }} disabled={loading || page <= 1} variant="outline">
            {i18n.t('Previous')}
          </Button>
          <span className="text-sm text-ink-dim">
            {i18n.t('Page {page} of {total}', { page, total: Math.ceil(total / PAGE_SIZE) })}
          </span>
          <Button onClick={() => { setLoading(true); setPage(p => p + 1) }} disabled={loading || page >= Math.ceil(total / PAGE_SIZE)} variant="outline">
            {i18n.t('Next')}
          </Button>
        </div>
      )}
    </div>
  )
}

export default AdminProducts
