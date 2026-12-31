import { useEffect, useRef, useState, type ReactNode, type SubmitEvent } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { getAdminProduct, createAdminProduct, updateAdminProduct, deleteAdminProduct, getCategories, uploadImages, createAdminVariant, deleteAdminVariant } from '../../lib/api'
import { HttpError } from '../../lib/api/core'
import { parseImages } from '../../lib/parseImages'
import { can, type Category, type Product } from '../../lib/types'
import { useLocale } from '../../contexts/LocaleContext'
import { useAuth } from '../../contexts/AuthContext'
import { useProductWrites } from '../../contexts/ProductWrites'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { PageState } from '../../components/PageState'
import { Input, Textarea } from '../../components/Input'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { ProductFields, PhotoFields } from './ProductFields'
import { ProductDocumentsEditor } from './documents/ProductDocumentsEditor'
import { AdminHeading } from './AdminHeading'
import { ShippingEditor } from './ShippingEditor'
import { SizeEditor, SizeProblem } from './SizeEditor'
import { UnsavedChanges } from './UnsavedChanges'
import { focusOnMount, keepPlace, showMessage, watchFocus } from './focusOnMount'
import { changesOf, isUnsaved, keepLost, type Size, type SizeDraft } from './sizeDraft'

const grid = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-3'
const blank = { price: 0, stock: 0, images: null, details: {} } as Product

export default function AdminProduct() {
  const { id } = useParams()
  return <ProductScreen key={id} id={id === 'new' ? undefined : Number(id)} />
}

function ProductScreen({ id }: { id?: number }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const writes = useProductWrites()
  // A size saved from the stock list can still be on its way. Its old quantity must not appear here.
  const [waiting, setWaiting] = useState(id !== undefined && writes.pending.has(id))
  if (waiting && !writes.pending.has(id!)) setWaiting(false)
  const { data, loading, error } = useAdminFetch(async signal => {
    if (waiting) return null
    const [product, categories] = await Promise.all([id === undefined ? blank : getAdminProduct(id, signal), getCategories(signal)])
    return { product, categories }
  }, [id, waiting])
  const title = !id ? i18n.t('Add Product') : data ? locale === 'ar' ? data.product.name_ar : data.product.name_en : i18n.t('Product')
  return <div className="max-w-[55rem]">
    <AdminHeading title={title} back="/admin/products" />
    {!id && !can(user, 'edit_products_and_stock') ? <p role="alert">{i18n.t('You do not have access to this page. Ask the owner for permission.')}</p>
      : <PageState loading={loading || waiting || (!data && !error)} error={error && i18n.t('Could not load this product.')}>
        {data && <ProductEditor loaded={data.product} categories={data.categories} />}
      </PageState>}
  </div>
}

/** Each part of this long screen shows its own result, beside the button staff used. */
type Part = 'product' | 'sizes' | 'delete'
type Message = { part: Part; text: string; failed?: boolean; moved?: boolean }

type Text = 'sku' | 'name_ar' | 'name_en' | 'description_ar' | 'description_en' | 'tags' | 'concentration' | 'volume' |
  'meta_title_ar' | 'meta_title_en' | 'meta_description_ar' | 'meta_description_en'

function ProductEditor({ loaded, categories }: { loaded: Product; categories: Category[] }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const catalogue = can(user, 'edit_products_and_stock'), wholesale = can(user, 'edit_wholesale_prices')
  const navigate = useNavigate()
  const { state } = useLocation()
  const writes = useProductWrites()
  const [product, setProduct] = useState(loaded)
  const [draft, setDraft] = useState<Partial<Product>>({})
  // `lost` is a typed quantity that a save could not use because the stock had changed.
  const [amounts, setAmounts] = useState<SizeDraft['values'][number] & { lost?: string }>({})
  const [sizeEdits, setSizeEdits] = useState<Omit<SizeDraft, 'product'>>({ values: {} })
  const [newSize, setNewSize] = useState(false)
  const [shippingDirty, setShippingDirty] = useState(false)
  const [addingSize, setAddingSize] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [addingDocuments, setAddingDocuments] = useState(false)
  const [creating, setCreating] = useState(false)
  const [sending, setSending] = useState(false)
  const [deleting, setDeleting] = useState<Size | 'product'>()
  const [message, setMessage] = useState<Message>()
  const [conflict, setConflict] = useState<{ moved: boolean }>()
  const files = useRef<HTMLInputElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const life = useRef<AbortController>(undefined)
  useEffect(() => {
    const controller = life.current = new AbortController()
    return () => controller.abort()
  }, [])

  const { id } = product
  const sized = !!product.sizes?.length
  const saving = creating || writes.pending.has(id)
  const shown = { ...product, ...draft }
  const photos = parseImages(shown.images)
  const whole: Size = { id: 0, price: product.price, wholesale_price: product.wholesale_price, stock: product.stock }
  const amountChanges = changesOf(whole, { product, values: { 0: amounts } })
  const changes = { ...Object.fromEntries(Object.entries(draft).filter(([key, value]) => value !== product[key as keyof Product])), ...amountChanges } as Partial<Product>
  const dirty = Object.keys(changes).length > 0
  const sizeDraft = { ...sizeEdits, product }
  const set = (change: Partial<Product>) => { setMessage(undefined); setDraft(current => ({ ...current, ...change })) }
  const amount = (value?: number | null) => value == null ? '' : value.toFixed(3)

  /** Runs one write at a time. A result that arrives after staff leave only updates the stock list. */
  async function write(part: Part, action: () => Promise<string>, failed: (e: unknown, moved: () => boolean) => string | Promise<string>) {
    if (saving || uploading) return
    const { signal } = life.current!
    setMessage(undefined); setConflict(undefined)
    writes.start(id, part === 'sizes' ? 'variant' : 'product')
    const moved = watchFocus()
    try {
      const text = await action()
      if (!signal.aborted) setMessage({ part, text, moved: moved() })
    } catch (e) {
      const text = await failed(e, moved)
      if (!signal.aborted) setMessage({ part, text, failed: true, moved: moved() })
    } finally {
      writes.finish(id, signal.aborted)
    }
  }
  const retry = i18n.t('Could not save. Check the details and try again.')
  const sameSku = i18n.t('Could not save. Check the details and that no other product uses this SKU, then try again.')

  async function create() {
    if (creating || uploading) return
    setMessage(undefined); setCreating(true)
    try {
      const { id } = await createAdminProduct({ ...changes, images: photos.length ? photos : undefined })
      if (!life.current!.signal.aborted) navigate(`/admin/products/${id}`, { replace: true, state: { saved: true, created: true } })
    } catch {
      setMessage({ part: 'product', text: sameSku, failed: true })
      setCreating(false)
    }
  }

  function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!id) return void create()
    if (!dirty || saving || uploading) return
    // Enter saves from any field, but the result appears beside the button.
    e.nativeEvent.submitter?.focus()
    const body: Parameters<typeof updateAdminProduct>[1] = { ...changes }
    const checksDetails = 'details' in body || 'images' in body
    if (checksDetails) body.details_version = product.details_version
    if ('stock' in body) body.stock_was = product.stock
    setSending(true)
    void write('product', async () => {
      const answer = await updateAdminProduct(id, body)
      // Staff can keep typing while this is saving. Those later changes are still unsaved.
      // The answer can also hold stock or details that someone else changed. Unless this save checked them,
      // keep the ones on screen, so that the next save still finds the conflict.
      setProduct(current => ({ ...current, ...body, ...answer,
        ...!('stock' in body) && { stock: current.stock },
        ...!checksDetails && { details: current.details, images: current.images, details_version: current.details_version } }))
      setDraft(current => Object.fromEntries(Object.entries(current).filter(([key, value]) => value !== draft[key as keyof Product])))
      setAmounts(current => Object.fromEntries(Object.entries(current).filter(([key, value]) => key === 'lost' ? !('stock' in body) : value !== amounts[key as keyof typeof amounts])))
      return i18n.t('Product saved.')
    }, async (e, moved) => {
      const code = e instanceof HttpError && e.message
      if (code === 'Product details changed') { setConflict({ moved: moved() }); return '' }
      // Someone can also add the first size, which then holds the stock instead.
      if (!('stock' in body && e instanceof HttpError && e.status === 409)) return 'sku' in body ? sameSku : retry
      const fresh = await getAdminProduct(id).catch(() => undefined)
      if (fresh) {
        setProduct(current => ({ ...current, stock: fresh.stock, sizes: fresh.sizes, has_variants: fresh.has_variants }))
        setAmounts(({ stock, ...current }) => ({ ...current, lost: stock ?? current.lost }))
        return ''
      }
      return i18n.t('The stock changed while you were editing. Check the new quantities, then make your change again.')
    }).finally(() => setSending(false))
  }

  function addSize(form: HTMLFormElement) {
    if (saving || uploading) return
    const data = new FormData(form)
    const number = (name: string) => data.get(name) ? Number(data.get(name)) : undefined
    setAddingSize(true)
    void write('sizes', async () => {
      const size = await createAdminVariant(id, { name_ar: String(data.get('name_ar')), name_en: String(data.get('name_en')), sku: String(data.get('sku')),
        price: number('price'), wholesale_price: number('wholesale_price'), stock: number('stock') })
      form.reset()
      setProduct(current => ({ ...current, sizes: [...current.sizes ?? [], size], has_variants: true }))
      setAmounts(current => ({ ...current, stock: undefined }))
      return i18n.t('Size added.')
    }, e => e instanceof HttpError && e.status === 409 ? i18n.t('Another size already uses this SKU.') : retry).finally(() => setAddingSize(false))
  }
  const inUse = (e: unknown, message: string) => e instanceof HttpError && e.status === 409 ? message : i18n.t('Could not delete. Check your connection and try again.')
  function removeSize(size: Size) {
    void write('sizes', async () => {
      await deleteAdminVariant(size.id)
      setSizeEdits(current => ({ values: { ...current.values, [size.id]: {} }, problem: keepLost(current.problem, lost => lost.size.id === size.id) }))
      setProduct(current => {
        const sizes = current.sizes?.filter(old => old.id !== size.id)
        return { ...current, sizes, has_variants: !!sizes?.length }
      })
      return i18n.t('Size deleted.')
    }, e => inUse(e, i18n.t('Orders include this size, so you cannot delete it. Set its stock to 0 instead.')))
  }
  function remove() {
    void write('delete', async () => {
      await deleteAdminProduct(id)
      if (!life.current!.signal.aborted) navigate('/admin/products', { state: { saved: true, deleted: locale === 'ar' ? product.name_ar : product.name_en } })
      return ''
    }, e => inUse(e, i18n.t('Orders include this product, so you cannot delete it. Set all its stock to 0 instead.')))
  }

  async function upload(chosen: FileList | null) {
    if (!chosen?.length || uploading || saving) return
    const { signal } = life.current!
    setUploading(true); setMessage(undefined)
    try {
      const names = await uploadImages(Array.from(chosen), signal)
      if (!signal.aborted) setDraft(current => ({ ...current, images: JSON.stringify([...parseImages(current.images ?? product.images), ...names]) }))
    } catch {
      if (!signal.aborted) setMessage({ part: 'product', text: i18n.t('Upload failed'), failed: true })
    } finally {
      if (!signal.aborted) setUploading(false)
    }
  }

  function shownIn(part: Part) {
    const { text, failed, moved } = message?.part === part ? message : {}
    const line = text && <p tabIndex={-1} ref={moved ? keepPlace : showMessage} className={`py-2 font-semibold outline-none ${failed ? 'text-destructive' : 'text-success'}`}>{text}</p>
    return <><div role="status">{!failed && line}</div>{failed && line && <div role="alert">{line}</div>}</>
  }
  /** Typed values that no longer have a field. */
  const lostValues = (problem: SizeDraft['problem'], undo: () => void) => problem && !saving && <>
    <SizeProblem problem={problem} />
    <button type="button" className="admin-button" onClick={() => { saveButton.current?.focus(); undo() }}>{i18n.t('Undo')}</button>
  </>
  const text = (key: Text, label: string, required = false) => {
    const lang = key.endsWith('_ar') ? 'ar' : key.endsWith('_en') ? 'en' : undefined
    const props = { lang, dir: lang ? lang === 'ar' ? 'rtl' : 'ltr' : 'auto', required, value: shown[key] ?? '' }
    return <label key={key}>{label}{key.startsWith('description')
      ? <Textarea {...props} rows={6} className="resize-y" onChange={e => set({ [key]: e.target.value })} />
      : <Input {...props} onChange={e => set({ [key]: e.target.value })} />}</label>
  }
  const amountField = (key: 'price' | 'wholesale_price', label: string) => <label>{label}
    <Input dir="ltr" type="number" inputMode="decimal" min="0" step="0.001" required={key === 'price'} value={amounts[key] ?? amount(product[key])}
      onChange={e => { setMessage(undefined); setAmounts({ ...amounts, [key]: e.target.value }) }} /></label>

  return <>
    {state?.created && <p role="status" tabIndex={-1} ref={focusOnMount} className="pb-3 font-semibold text-success outline-none">{i18n.t('Product added. You can now add sizes.')}</p>}
    <form className="admin-fields space-y-4" onSubmit={save}>
      {catalogue && <fieldset disabled={creating} className="min-w-0 space-y-4">
        <div className={grid}>
          {text('name_ar', i18n.t('Name (AR)'), true)}
          {text('name_en', i18n.t('Name (EN)'), true)}
          {text('sku', i18n.t('SKU'), true)}
          <label>{i18n.t('Category')}<select value={shown.category_id ?? ''} onChange={e => set({ category_id: e.target.value ? Number(e.target.value) : null })}>
            <option value="">{i18n.t('No category')}</option>
            {categories.map(c => <option key={c.id} value={c.id}>{locale === 'ar' ? c.name_ar : c.name_en}</option>)}
          </select></label>
          {amountField('price', i18n.t('Price'))}
          {wholesale && amountField('wholesale_price', i18n.t('Wholesale Price'))}
          {!sized && <label>{i18n.t('Stock')}<Input dir="ltr" type="number" inputMode="numeric" min="0" step="1" required disabled={addingSize} value={amounts.stock ?? product.stock}
            onChange={e => { setMessage(undefined); setAmounts({ ...amounts, stock: e.target.value }) }} /></label>}
        </div>
        <label className="admin-check"><input type="checkbox" checked={!!shown.featured} onChange={e => set({ featured: Number(e.target.checked) })} />{i18n.t('Featured')}</label>
        <Section title={i18n.t('Images')}>
          <PhotoFields files={photos} details={shown.details} onChange={details => set({ details })} onFiles={next => set({ images: JSON.stringify(next) })} />
          <button type="button" className="admin-button" aria-disabled={uploading || saving} onClick={() => { if (!uploading && !saving) files.current?.click() }}>
            {uploading ? i18n.t('Uploading...') : i18n.t('Upload Images')}</button>
          <input ref={files} type="file" multiple accept="image/*" hidden onChange={e => { void upload(e.target.files); e.target.value = '' }} />
        </Section>
        <Section title={i18n.t('Description')}>
          <div className={grid}>{text('description_ar', i18n.t('Description (AR)'))}{text('description_en', i18n.t('Description (EN)'))}</div>
        </Section>
        <details><summary>{i18n.t('Fragrance notes and FAQ')}</summary>
          <ProductFields details={shown.details} onChange={details => set({ details })} /></details>
        <details><summary>{i18n.t('Tags and search engine text')}</summary><div className={grid}>
          {text('tags', i18n.t('Tags (comma-separated)'))}
          {text('concentration', i18n.t('Concentration'))}
          {text('volume', i18n.t('Volume'))}
          {text('meta_title_ar', i18n.t('Meta Title (AR)'))}
          {text('meta_title_en', i18n.t('Meta Title (EN)'))}
          {text('meta_description_ar', i18n.t('Meta Description (AR)'))}
          {text('meta_description_en', i18n.t('Meta Description (EN)'))}
        </div></details>
      </fieldset>}
      {!catalogue && wholesale && amountField('wholesale_price', i18n.t('Wholesale Price'))}
      {conflict && <p role="alert" tabIndex={-1} ref={conflict.moved ? keepPlace : focusOnMount} className="text-destructive outline-none">{i18n.t('This product changed. Copy your changes, then reload the page.')}</p>}
      {lostValues(amounts.lost === undefined ? undefined : { stale: true, lost: [{ size: whole, field: 'stock', value: amounts.lost }] },
        () => setAmounts(current => ({ ...current, lost: undefined })))}
      {shownIn('product')}
      <button ref={saveButton} className="admin-button admin-go" aria-disabled={saving || uploading || (!!id && !dirty)}>{saving ? i18n.t('Saving...') : id ? i18n.t('Save') : i18n.t('Add Product')}</button>
    </form>

    {!!id && (sized || catalogue || sizeEdits.problem) && <Section title={i18n.t('Sizes')}>
      {sized ? <SizeEditor draft={sizeDraft} onRemove={catalogue ? setDeleting : undefined}
        onChange={({ product: { sizes, stock }, ...edits }) => { setMessage(undefined); setSizeEdits(edits); setProduct(current => ({ ...current, sizes, stock, has_variants: !!sizes?.length })) }}
        onSettled={(saved, moved) => { if (saved) setMessage({ part: 'sizes', text: i18n.t('Sizes saved.'), moved }) }} />
        : <>
          {lostValues(sizeEdits.problem, () => setSizeEdits({ values: {} }))}
          {catalogue && <p>{i18n.t('This product has no separate sizes. Once you add one, each size has its own stock.')}</p>}
        </>}
      {shownIn('sizes')}
      {catalogue && <details className="admin-fields"><summary>{i18n.t('Add a size')}</summary>
        <form className="space-y-3" onInput={() => setNewSize(true)} onReset={() => setNewSize(false)} onSubmit={e => { e.preventDefault(); addSize(e.currentTarget) }}>
          <fieldset disabled={addingSize} className={`min-w-0 ${grid}`}>
            <label>{i18n.t('Name (AR)')}<Input name="name_ar" lang="ar" dir="rtl" required /></label>
            <label>{i18n.t('Name (EN)')}<Input name="name_en" lang="en" dir="ltr" required /></label>
            <label>{i18n.t('SKU')}<Input name="sku" dir="auto" required /></label>
            <label>{i18n.t('Price')}<Input name="price" dir="ltr" type="number" inputMode="decimal" min="0" step="0.001" placeholder={amount(product.price)} /></label>
            {wholesale && <label>{i18n.t('Wholesale Price')}<Input name="wholesale_price" dir="ltr" type="number" inputMode="decimal" min="0" step="0.001" placeholder={amount(product.wholesale_price)} /></label>}
            <label>{i18n.t('Stock')}<Input name="stock" dir="ltr" type="number" inputMode="numeric" min="0" step="1" defaultValue="0" required /></label>
          </fieldset>
          <p className="text-sm text-ink-muted">{i18n.t('Leave a size price empty to use the product price.')}</p>
          <button className="admin-button" aria-disabled={saving || uploading}>{i18n.t('Add size')}</button>
        </form></details>}
    </Section>}
    {!!id && catalogue && <Section title={i18n.t('International shipping')}><ShippingEditor product={product} onDirty={setShippingDirty} /></Section>}
    {!!id && can(user, 'manage_documents_and_library') && <div className="admin-section">
      <ProductDocumentsEditor product={id} name={locale === 'ar' ? product.name_ar : product.name_en} onUnsaved={setAddingDocuments} /></div>}
    {!!id && catalogue && <div className="admin-section">{shownIn('delete')}<button type="button" className="admin-button text-destructive" aria-disabled={saving || uploading}
      onClick={() => { if (!saving && !uploading) setDeleting('product') }}>{i18n.t('Delete product')}</button></div>}
    {deleting && <ConfirmDialog message={deleting === 'product' ? i18n.t('Delete this product?') : i18n.t('Delete the size {name}?', { name: locale === 'ar' ? deleting.name_ar : deleting.name_en })}
      onCancel={() => setDeleting(undefined)} onConfirm={() => {
        setDeleting(undefined)
        if (deleting === 'product') remove()
        else removeSize(deleting)
      }} />}
    {/* A value typed back during a save matches `product`, but the save is about to replace it. */}
    <UnsavedChanges when={dirty || sending || newSize || shippingDirty || uploading || addingDocuments || amounts.lost !== undefined || isUnsaved(sizeDraft)} />
  </>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="admin-section"><h2>{title}</h2>{children}</section>
}
