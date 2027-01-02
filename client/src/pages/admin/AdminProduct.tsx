import { useEffect, useRef, useState, type ReactNode, type SubmitEvent } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { packSize } from '../../../../server/lib/packSize'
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
import { SizeEditor, SizePriceHint, SizeProblem, WholesaleHint } from './SizeEditor'
import { UnsavedChanges } from './UnsavedChanges'
import { focusOnMount, keepPlace, showMessage, watchFocus } from './focusOnMount'
import { changeCount, changedTarget, changesOf, isUnsaved, keepLost, priceTarget, sameProduct, stockTarget, withNewStock, type Size, type SizeDraft } from './sizeDraft'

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
    const [product, categories] = await Promise.all([id === undefined ? blank : getAdminProduct(id, signal), getCategories(signal, 'no-cache')])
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

function identity({ sku, name_ar, name_en, volume }: Product) {
  return { sku, name_ar, name_en, volume: volume ?? null }
}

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
  const [amounts, setAmounts] = useState<SizeDraft['values'][number] & Pick<SizeDraft, 'problem'>>({})
  const [sizeEdits, setSizeEdits] = useState<Omit<SizeDraft, 'product'>>({ values: {} })
  const [newSize, setNewSize] = useState(false)
  const [sizeConflict, setSizeConflict] = useState<{ moved: boolean }>()
  const [newStock, setNewStock] = useState<{ value?: string; previous?: string }>({})
  const [shipping, setShipping] = useState({ dirty: false, expired: false, key: 0 })
  const [addingSize, setAddingSize] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [addingDocuments, setAddingDocuments] = useState(false)
  const [creating, setCreating] = useState(false)
  const [sending, setSending] = useState(false)
  const [deleting, setDeleting] = useState<Size | 'product'>()
  const [message, setMessage] = useState<Message>()
  const [conflict, setConflict] = useState<{ moved: boolean }>()
  const [targetChanged, setTargetChanged] = useState<{ moved: boolean }>()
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
  const changes = { ...Object.fromEntries(Object.entries(draft).filter(([key, value]) =>
    value !== (key === 'volume' ? product.volume ?? '' : product[key as keyof Product]))), ...amountChanges } as Partial<Product>
  const dirty = Object.keys(changes).length > 0
  const blocked = !!targetChanged && Object.keys(amountChanges).length > 0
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

  function reviewNewSizeStock(part: 'product' | 'sizes') {
    setNewStock(current => current.value === '' || (part === 'product' && current.value === undefined)
      ? current : { value: '', previous: current.value ?? '0' })
  }

  async function refreshStock(part: 'product' | 'sizes', moved?: () => boolean) {
    const fresh = await getAdminProduct(id).catch(() => undefined)
    if (fresh) {
      if (moved && !fresh.has_variants && (!sameProduct(product, fresh) || product.volume !== fresh.volume)) {
        setTargetChanged({ moved: moved() })
        return ''
      }
      const refreshed = part === 'sizes' && sized && isUnsaved(sizeDraft) ? withNewStock(sizeDraft, fresh) : undefined
      if (refreshed) setSizeEdits({ values: refreshed.values, problem: refreshed.problem })
      if (refreshed?.problem?.targetChanged !== undefined) return ''
      setProduct(current => ({ ...current, stock: fresh.stock, sizes: fresh.sizes, has_variants: fresh.has_variants }))
      setAmounts(({ stock, ...current }) => {
        if (stock === undefined) return current
        const previous = keepLost(current.problem, entry => entry.field === 'stock')
        return { ...current, problem: { stale: true, lost: [...previous?.lost ?? [], { size: whole, field: 'stock', value: stock }] } }
      })
      reviewNewSizeStock(part)
      if (part === 'product' || refreshed) return '' // SizeProblem already shows the conflict.
    }
    return i18n.t('The stock changed while you were editing. Check the new quantities, then make your change again.')
  }

  function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!id) return void create()
    if (!dirty || blocked || saving || uploading) return
    // Enter saves from any field, but the result appears beside the button.
    e.nativeEvent.submitter?.focus()
    const body: Parameters<typeof updateAdminProduct>[1] = { ...changes, price_target: priceTarget(product, whole, changes) }
    if ('sku' in body || 'name_ar' in body || 'name_en' in body || 'volume' in body) body.identity_was = identity(product)
    const checksDetails = 'details' in body || 'images' in body
    if (checksDetails) body.details_version = product.details_version
    if ('stock' in body) {
      body.stock_was = product.stock
      body.stock_target = stockTarget(product)
    }
    setSending(true)
    void write('product', async () => {
      const answer = await updateAdminProduct(id, body)
      // A separate product rename must not move a pending size edit to the new name.
      if (sized && !sameProduct(product, { ...product, ...changes }) && changeCount(sizeDraft)) {
        setSizeEdits({ ...sizeEdits, problem: changedTarget(sizeDraft).problem })
      }
      const replaced = answer.sku !== product.sku && answer.name_ar !== product.name_ar && answer.name_en !== product.name_en
      if (replaced || ('volume' in body && packSize(product.volume) !== packSize(answer.volume))) {
        // Refresh a clean form, but keep an open shipping draft available to copy.
        setShipping(current => current.dirty ? { ...current, expired: true } : { ...current, key: current.key + 1 })
      }
      // Staff can keep typing while this is saving. Those later changes are still unsaved.
      // Keep unchecked values on screen so the next save or deletion still detects concurrent changes.
      setProduct(current => ({ ...current, ...changes, ...answer, ...identity({ ...current, ...changes }),
        ...!('concentration' in body) && { concentration: current.concentration },
        ...!('stock' in body) && { stock: current.stock },
        ...!('price' in body) && { price: current.price },
        ...!('wholesale_price' in body) && { wholesale_price: current.wholesale_price },
        ...!checksDetails && { details: current.details, images: current.images, details_version: current.details_version } }))
      setDraft(current => Object.fromEntries(Object.entries(current).filter(([key, value]) => value !== draft[key as keyof Product])))
      setAmounts(current => ({ ...Object.fromEntries(Object.entries(current).filter(([key, value]) => value !== amounts[key as keyof typeof amounts])),
        problem: keepLost(current.problem, entry => entry.field in changes) }))
      return i18n.t('Product saved.')
    }, async (e, moved) => {
      const code = e instanceof HttpError && e.message
      if (code === 'Product details changed' || code === 'PRODUCT_IDENTITY_CHANGED') { setConflict({ moved: moved() }); return '' }
      if (code === 'PRICE_CHANGED') {
        const fresh = await getAdminProduct(id).catch(() => undefined)
        if (!fresh) return retry
        if (sameProduct(product, fresh) && (product.volume ?? null) === (fresh.volume ?? null)) {
          const prices = { price: fresh.price, wholesale_price: fresh.wholesale_price }
          setProduct(current => ({ ...current, ...prices }))
          setAmounts(current => {
            const original = { ...product, sizes: undefined }
            const { values, problem } = withNewStock({ product: original, values: { 0: current }, problem: current.problem }, { ...original, ...prices })
            return { ...values[0], problem }
          })
          return ''
        }
      }
      if (code === 'STOCK_TARGET_CHANGED' || code === 'PRICE_TARGET_CHANGED' || code === 'PRICE_CHANGED') {
        setTargetChanged({ moved: moved() })
        return ''
      }
      if (code === 'PRODUCT_STOCK_IN_USE') return i18n.t('You cannot change the volume while an order for this product can still be cancelled or returned. Keep the original volume to save other changes.')
      if (code === 'PRODUCT_REPLACEMENT_IN_USE') return i18n.t('You cannot replace this product while an order can still be cancelled or returned. Add the new product separately.')
      if (code === 'PRODUCT_HAS_REVIEWS') return i18n.t('You cannot replace this product because it has reviews. Add the new product separately.')
      if (code === 'PRODUCT_REPLACEMENT_HAS_DOCUMENTS') return i18n.t('You cannot replace this product while it has linked documents. Add a new product or review the documents and unlink them first.')
      if (code === 'PRODUCT_REPLACEMENT_ON_SALE') return i18n.t('A running or upcoming sale includes this product. Add the new product separately or ask sales staff to pause the sale first.')
      // Someone can also add the first size, which then holds the stock instead.
      if (!('stock' in body && e instanceof HttpError && e.status === 409)) return 'sku' in body ? sameSku : retry
      return refreshStock('product', moved)
    }).finally(() => setSending(false))
  }

  function addSize(form: HTMLFormElement) {
    if (saving || uploading || sizeConflict) return
    const data = new FormData(form)
    const number = (name: string) => data.get(name) ? Number(data.get(name)) : undefined
    setAddingSize(true)
    void write('sizes', async () => {
      const size = await createAdminVariant(id, { name_ar: String(data.get('name_ar')), name_en: String(data.get('name_en')), sku: String(data.get('sku')),
        price: number('price'), wholesale_price: number('wholesale_price'), stock: number('stock'),
        stock_target: identity(loaded),
        ...sized ? { expected_sized: true } : { stock_was: product.stock } })
      form.reset()
      setNewStock({})
      setProduct(current => ({ ...current, sizes: [...current.sizes ?? [], size], has_variants: true }))
      setAmounts(current => ({ ...current, stock: undefined }))
      return i18n.t('Size added.')
    }, (e, moved) => {
      if (e instanceof HttpError && e.message === 'SIZE_LABEL_MISMATCH') return i18n.t('Enter the same size in Arabic and English.')
      if (!(e instanceof HttpError) || e.status !== 409) return retry
      if (e.message === 'STOCK_CHANGED') return refreshStock('sizes')
      if (e.message === 'PRODUCT_STOCK_IN_USE') return i18n.t('You cannot add the first size while an order for this product can still be cancelled or returned.')
      if (e.message === 'STOCK_TARGET_CHANGED') { setSizeConflict({ moved: moved() }); return '' }
      return i18n.t('Another size already uses this SKU.')
    }).finally(() => setAddingSize(false))
  }
  const inUse = (e: unknown, message: string) => e instanceof HttpError && e.status === 409 ? message : i18n.t('Could not delete. Check your connection and try again.')
  function removeSize(size: Size) {
    void write('sizes', async () => {
      const { product_stock } = await deleteAdminVariant(size.id, size.stock)
      const sizes = product.sizes?.filter(old => old.id !== size.id)
      const edits = { values: { ...sizeEdits.values, [size.id]: {} }, problem: keepLost(sizeEdits.problem, lost => lost.size.id === size.id) }
      // Another editor may have added or removed a size since this form opened.
      if (product_stock !== null) {
        const next = { ...product, stock: product_stock, sizes: [], has_variants: false }
        setProduct(next)
        setSizeEdits(sizes?.length ? withNewStock({ ...edits, product }, next) : edits)
      } else {
        setSizeEdits(edits)
        if (sizes?.length) setProduct({ ...product, sizes })
        else await refreshStock('product')
      }
      return i18n.t('Size deleted.')
    }, async e => {
      if (e instanceof HttpError && e.message === 'STOCK_CHANGED') {
        const fresh = await getAdminProduct(id).catch(() => undefined)
        if (!fresh) return i18n.t('Could not delete. Check your connection and try again.')
        const { values, problem } = withNewStock(sizeDraft, fresh)
        setSizeEdits({ values, problem })
        setProduct(current => ({ ...current, stock: fresh.stock, sizes: fresh.sizes, has_variants: fresh.has_variants }))
        return ''
      }
      if (e instanceof HttpError && e.message === 'SIZE_STOCK_MISMATCH') {
        return i18n.t('This size still has stock. Before deleting it, make sure the product and size have the same volume, retail price and wholesale price. Ask the owner to check any prices you cannot edit.')
      }
      return inUse(e, i18n.t('Orders include this size, so you cannot delete it. Set its stock to 0 instead.'))
    })
  }
  function remove() {
    void write('delete', async () => {
      await deleteAdminProduct(product)
      if (!life.current!.signal.aborted) navigate('/admin/products', { state: { saved: true, deleted: locale === 'ar' ? product.name_ar : product.name_en } })
      return ''
    }, e => e instanceof HttpError && e.message === 'PRODUCT_CHANGED'
      ? i18n.t('The product or its stock changed. Copy any unsaved edits, then reload and review the product before deleting it.')
      : inUse(e, i18n.t('Orders include this product, so you cannot delete it. Set all its stock to 0 instead.')))
  }

  async function upload(chosen: FileList | null) {
    if (!chosen?.length || uploading || saving) return
    const { signal } = life.current!
    setUploading(true); setMessage(undefined)
    try {
      const selected = Array.from(chosen)
      const names = await uploadImages(selected, signal)
      if (signal.aborted) return
      setDraft(current => ({ ...current, images: JSON.stringify([...parseImages(current.images ?? product.images), ...names]) }))
      if (names.length < selected.length) {
        const text = i18n.t('Only {uploaded} of {total} photos uploaded. Try uploading the missing photos again.', { uploaded: names.length, total: selected.length })
        setMessage({ part: 'product', text, failed: true })
      }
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
      {targetChanged && <p role="alert" tabIndex={-1} ref={targetChanged.moved ? keepPlace : focusOnMount} className="text-destructive outline-none">{i18n.t('The product or size changed. Copy your changes, then reload the page and check the product and size.')}</p>}
      {lostValues(amounts.problem, () => setAmounts(current => ({ ...current, problem: undefined })))}
      {shownIn('product')}
      <button ref={saveButton} className="admin-button admin-go" aria-disabled={saving || uploading || blocked || (!!id && !dirty)}>{saving ? i18n.t('Saving...') : id ? i18n.t('Save') : i18n.t('Add Product')}</button>
    </form>

    {!!id && (sized || catalogue || sizeEdits.problem) && <Section title={i18n.t('Sizes')}>
      {sized ? <SizeEditor draft={sizeDraft} onRemove={catalogue ? setDeleting : undefined}
        onChange={({ product: { sizes, stock }, ...edits }) => {
          if (!sizes?.length) reviewNewSizeStock('sizes')
          setMessage(undefined); setSizeEdits(edits); setProduct(current => ({ ...current, sizes, stock, has_variants: !!sizes?.length }))
        }}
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
            <label>{i18n.t('Price')}<Input name="price" dir="ltr" type="number" inputMode="decimal" min="0" step="0.001" aria-describedby="new-size-price" /></label>
            {wholesale && <label>{i18n.t('Wholesale Price')}<Input name="wholesale_price" dir="ltr" type="number" inputMode="decimal" min="0" step="0.001" aria-describedby="new-size-wholesale" /></label>}
            <label>{i18n.t('Stock')}<Input name="stock" dir="ltr" type="number" inputMode="numeric" min="0" step="1" required
              value={newStock.value ?? '0'} onChange={e => setNewStock({ value: e.target.value })} />
              {newStock.previous !== undefined && <span>{i18n.t('You entered:')} <bdi>{newStock.previous}</bdi></span>}</label>
          </fieldset>
          <SizePriceHint id="new-size-price" />
          {wholesale && <WholesaleHint id="new-size-wholesale" sized />}
          {sizeConflict && <p role="alert" tabIndex={-1} ref={sizeConflict.moved ? keepPlace : focusOnMount} className="text-destructive outline-none">{i18n.t('This product changed. Copy your changes, then reload the page.')}</p>}
          <button className="admin-button" aria-disabled={saving || uploading || !!sizeConflict}>{i18n.t('Add size')}</button>
        </form></details>}
    </Section>}
    {!!id && catalogue && <Section title={i18n.t('International shipping')}>
      <ShippingEditor key={shipping.key} product={product} expired={shipping.expired} onDirty={dirty => setShipping(current => ({ ...current, dirty }))} />
    </Section>}
    {!!id && can(user, 'manage_documents_and_library') && <div className="admin-section">
      <ProductDocumentsEditor product={product} onUnsaved={setAddingDocuments} /></div>}
    {!!id && catalogue && <div className="admin-section">{shownIn('delete')}<button type="button" className="admin-button text-destructive" aria-disabled={saving || uploading}
      onClick={() => { if (!saving && !uploading) setDeleting('product') }}>{i18n.t('Delete product')}</button></div>}
    {deleting && <ConfirmDialog message={deleting === 'product' ? i18n.t('Delete this product?') : i18n.t('Delete the size {name}?', { name: locale === 'ar' ? deleting.name_ar : deleting.name_en })}
      onCancel={() => setDeleting(undefined)} onConfirm={() => {
        setDeleting(undefined)
        if (deleting === 'product') remove()
        else removeSize(deleting)
      }} />}
    {/* A value typed back during a save matches `product`, but the save is about to replace it. */}
    <UnsavedChanges when={dirty || sending || newSize || shipping.dirty || uploading || addingDocuments || !!amounts.problem || isUnsaved(sizeDraft)} />
  </>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="admin-section"><h2>{title}</h2>{children}</section>
}
