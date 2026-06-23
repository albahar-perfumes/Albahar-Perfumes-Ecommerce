import { useEffect, useState, useCallback, useRef, Fragment } from 'react'
import { getAdminProducts, createAdminProduct, updateAdminProduct, deleteAdminProduct, getCategories, uploadImages } from '../../lib/api'
import { formatKWD } from '../../lib/pricing'
import { useLocale } from '../../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { Seo } from '../../components/Seo'
import { Input, Textarea } from '../../components/Input'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import type { Product, Category } from '../../lib/types'
import { i18n } from '@lingui/core'

const EMPTY_FORM = { sku: '', name_ar: '', name_en: '', description_ar: '', description_en: '', price: '0', wholesale_price: '', stock: '0', category_id: '', tags: '', concentration: '', volume: '', images: '', featured: false }

export function AdminProducts() {
  useLingui()
  const { locale } = useLocale()
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const qTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [editId, setEditId] = useState<number | null>(null)
  const [editData, setEditData] = useState<Partial<Product>>({})
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadedFiles, setUploadedFiles] = useState<string[]>([])
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [showMoreEdit, setShowMoreEdit] = useState(false)

  const load = useCallback(() => {
    getAdminProducts(debouncedQ || undefined).then(setProducts).catch((e) => {
      if (e?.name === 'AbortError') return
      setError(i18n.t('Failed to load products'))
    })
    getCategories().then(setCategories).catch((e) => {
      if (e?.name === 'AbortError') return
      console.error(e)
    })
  }, [debouncedQ])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    clearTimeout(qTimer.current)
    qTimer.current = setTimeout(() => setDebouncedQ(q), 300)
    return () => clearTimeout(qTimer.current)
  }, [q])

  function saveEdit() {
    if (editId == null) return
    setError('')
    updateAdminProduct(editId, editData).then(() => {
      setEditId(null)
      setEditData({})
      setShowMoreEdit(false)
      load()
    }).catch((e) => setError(e instanceof Error ? e.message : (i18n.t('Update failed'))))
  }

  function confirmDelete(id: number) {
    setConfirmDeleteId(id)
  }

  function createProduct() {
    if (!form.sku || !form.name_ar || !form.name_en) {
      setError(i18n.t('SKU, Name (EN), and Name (AR) are required'))
      return
    }
    setError('')
    const body: Record<string, unknown> = {
      sku: form.sku,
      name_ar: form.name_ar,
      name_en: form.name_en,
      description_ar: form.description_ar,
      description_en: form.description_en,
      price: Number(form.price),
      stock: Number(form.stock),
      featured: form.featured ? 1 : 0,
    }
    if (form.category_id) body.category_id = Number(form.category_id)
    if (form.tags) body.tags = form.tags
    if (form.concentration) body.concentration = form.concentration
    if (form.volume) body.volume = form.volume
    if (form.images) {
      body.images = form.images.split(',').map((s) => s.trim()).filter(Boolean)
    } else if (uploadedFiles.length > 0) {
      body.images = uploadedFiles
    }
    if (form.wholesale_price) body.wholesale_price = Number(form.wholesale_price)
    createAdminProduct(body as Partial<Product>).then(() => {
      setShowForm(false)
      setForm(EMPTY_FORM)
      setUploadedFiles([])
      setError('')
      load()
    }).catch((e) => setError(e instanceof Error ? e.message : (i18n.t('Creation failed'))))
  }

  async function handleUpload(files: FileList | null) {
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      const names = await uploadImages(files)
      setUploadedFiles(names)
    } catch (e) {
      setError(e instanceof Error ? e.message : (i18n.t('Upload failed')))
    } finally {
      setUploading(false)
    }
  }

  return (
    <div>
      <Seo title={i18n.t('Manage Products')} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">{i18n.t('Products')}</h1>
        <Button onClick={() => { setShowForm(!showForm); if (!showForm) { setForm(EMPTY_FORM); setError('') } }}>{showForm ? (i18n.t('Cancel')) : (i18n.t('Add Product'))}</Button>
      </div>

      {error && <p className="mb-4 text-sm text-destructive bg-red-50 px-3 py-2 rounded-lg">{error}</p>}

      {showForm && (
        <div className="p-4 mb-6 rounded-xl border border-gray-200 space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <Input type="text" placeholder={i18n.t('SKU *')} value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
            <Input type="text" placeholder={i18n.t('Name (EN) *')} value={form.name_en} onChange={(e) => setForm({ ...form, name_en: e.target.value })} />
            <Input type="text" placeholder={i18n.t('Name (AR) *')} value={form.name_ar} onChange={(e) => setForm({ ...form, name_ar: e.target.value })} />
            <Textarea placeholder={i18n.t('Description (EN)')} value={form.description_en} onChange={(e) => setForm({ ...form, description_en: e.target.value })} className="min-h-[96px] resize-y" />
            <Textarea placeholder={i18n.t('Description (AR)')} value={form.description_ar} onChange={(e) => setForm({ ...form, description_ar: e.target.value })} className="min-h-[96px] resize-y" />
            <Input type="number" placeholder={i18n.t('Price')} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
            <Input type="number" placeholder={i18n.t('Wholesale Price')} value={form.wholesale_price} onChange={(e) => setForm({ ...form, wholesale_price: e.target.value })} />
            <Input type="number" placeholder={i18n.t('Stock')} value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
            <select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} className="px-3 py-2 rounded-lg border border-gray-200 bg-white dark:bg-surface-raised text-sm">
              <option value="">{i18n.t('No category')}</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{locale === 'ar' ? c.name_ar : c.name_en}</option>)}
            </select>
            <Input type="text" placeholder={i18n.t('Tags (comma-separated)')} value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} />
            <Input type="text" placeholder={i18n.t('Concentration')} value={form.concentration} onChange={(e) => setForm({ ...form, concentration: e.target.value })} />
            <Input type="text" placeholder={i18n.t('Volume')} value={form.volume} onChange={(e) => setForm({ ...form, volume: e.target.value })} />
            <Input type="text" placeholder={i18n.t('Images (comma-separated filenames)')} value={form.images} onChange={(e) => setForm({ ...form, images: e.target.value })} />
            <div className="flex items-center gap-2">
              <label className="text-sm cursor-pointer px-3 py-2 rounded-md border border-border bg-bg hover:bg-surface transition-colors">
                {uploading ? (i18n.t('Uploading...')) : (i18n.t('Upload Images'))}
                <input type="file" multiple accept="image/*" className="hidden" onChange={(e) => handleUpload(e.target.files)} />
              </label>
              {uploadedFiles.length > 0 && <span className="text-xs text-green-600">{uploadedFiles.length} {i18n.t('uploaded')}</span>}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} />
              {i18n.t('Featured')}
            </label>
          </div>
          <Button onClick={createProduct}>{i18n.t('Create Product')}</Button>
        </div>
      )}

      <div className="mb-4 max-w-xs">
        <Input type="text" placeholder={i18n.t('Search products...')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-start">
              <th className="pb-2 font-semibold">{i18n.t('SKU')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Name (EN)')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Name (AR)')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Price')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Wholesale')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Stock')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Featured')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              editId === p.id ? (
                <Fragment key={p.id}>
                  <tr className="border-b border-gray-100">
                    <td className="py-2"><Input type="text" value={editData.sku || ''} onChange={(e) => setEditData({ ...editData, sku: e.target.value })} /></td>
                    <td className="py-2"><Input type="text" value={editData.name_en || ''} onChange={(e) => setEditData({ ...editData, name_en: e.target.value })} /></td>
                    <td className="py-2"><Input type="text" value={editData.name_ar || ''} onChange={(e) => setEditData({ ...editData, name_ar: e.target.value })} /></td>
                    <td className="py-2"><Input type="number" value={editData.price ?? ''} onChange={(e) => setEditData({ ...editData, price: Number(e.target.value) })} /></td>
                    <td className="py-2"><Input type="number" value={editData.wholesale_price ?? ''} onChange={(e) => setEditData({ ...editData, wholesale_price: e.target.value ? Number(e.target.value) : null })} /></td>
                    <td className="py-2"><Input type="number" value={editData.stock ?? ''} onChange={(e) => setEditData({ ...editData, stock: Number(e.target.value) })} /></td>
                    <td className="py-2">
                      <input type="checkbox" checked={!!editData.featured} onChange={(e) => setEditData({ ...editData, featured: e.target.checked ? 1 : 0 })} />
                    </td>
                    <td className="py-2 flex gap-2">
                      <Button onClick={saveEdit}>{i18n.t('Save')}</Button>
                      <Button onClick={() => { setEditId(null); setEditData({}); setShowMoreEdit(false) }} variant="ghost">{i18n.t('Cancel')}</Button>
                      <Button onClick={() => setShowMoreEdit(!showMoreEdit)} variant="ghost">{showMoreEdit ? i18n.t('Show less') : i18n.t('Show more')}</Button>
                    </td>
                  </tr>
                   {showMoreEdit && (
                    <>
                      <tr className="border-b border-gray-100">
                        <td colSpan={8} className="py-3 px-2">
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <label className="block text-xs font-medium mb-1">{i18n.t('Description (EN)')}</label>
                              <Textarea value={editData.description_en || ''} onChange={(e) => setEditData({ ...editData, description_en: e.target.value })} className="min-h-[120px] resize-y" />
                            </div>
                            <div>
                              <label className="block text-xs font-medium mb-1">{i18n.t('Description (AR)')}</label>
                              <Textarea value={editData.description_ar || ''} onChange={(e) => setEditData({ ...editData, description_ar: e.target.value })} className="min-h-[120px] resize-y" />
                            </div>
                          </div>
                        </td>
                      </tr>
                      <tr className="border-b border-gray-100">
                        <td colSpan={8} className="py-3 px-2">
                          <label className="block text-xs font-medium mb-2">{i18n.t('Images')}</label>
                          <div className="flex flex-wrap gap-3 mb-3">
                            {(typeof editData.images === 'string' ? (() => { try { const arr = JSON.parse(editData.images); return Array.isArray(arr) ? arr : []; } catch { return editData.images.split(',').map((s: string) => s.trim()).filter(Boolean) } })() : Array.isArray(editData.images) ? editData.images : []).map((img: string, i: number) => (
                              <div key={i} className="relative group w-24 h-24 rounded-lg overflow-hidden bg-surface border border-border">
                                <img src={`/imgs/${img}`} alt="" className="w-full h-full object-cover" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const imgs = typeof editData.images === 'string'
                                      ? (() => { try { const arr = JSON.parse(editData.images); return Array.isArray(arr) ? arr : editData.images.split(',').map((s: string) => s.trim()).filter(Boolean); } catch { return editData.images.split(',').map((s: string) => s.trim()).filter(Boolean) } })()
                                      : Array.isArray(editData.images) ? [...editData.images] : []
                                    imgs.splice(i, 1)
                                    setEditData({ ...editData, images: JSON.stringify(imgs) })
                                  }}
                                  className="absolute top-1 right-1 bg-red-500 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs opacity-0 group-hover:opacity-100 transition-opacity"
                                >✕</button>
                              </div>
                            ))}
                            <label className="w-24 h-24 rounded-lg border-2 border-dashed border-border flex items-center justify-center cursor-pointer hover:border-primary transition-colors">
                              <span className="text-2xl text-ink-dim">+</span>
                              <input
                                type="file"
                                multiple
                                accept="image/*"
                                className="hidden"
                                onChange={async (e) => {
                                  if (!e.target.files || e.target.files.length === 0) return
                                  try {
                                    const names = await uploadImages(e.target.files)
                                    const imgs = typeof editData.images === 'string'
                                      ? (() => { try { const arr = JSON.parse(editData.images); return Array.isArray(arr) ? arr : editData.images.split(',').map((s: string) => s.trim()).filter(Boolean); } catch { return editData.images.split(',').map((s: string) => s.trim()).filter(Boolean) } })()
                                      : Array.isArray(editData.images) ? [...editData.images] : []
                                    setEditData({ ...editData, images: JSON.stringify([...imgs, ...names]) })
                                  } catch (err) {
                                    setError(err instanceof Error ? err.message : i18n.t('Upload failed'))
                                  }
                                }}
                              />
                            </label>
                          </div>
                        </td>
                      </tr>
                    </>
                   )}
                </Fragment>
              ) : (
                <tr key={p.id} className="border-b border-border hover:bg-surface transition-colors">
                  <td className="py-2 font-mono text-xs">{p.sku}</td>
                  <td className="py-2">{p.name_en}</td>
                  <td className="py-2">{p.name_ar}</td>
                  <td className="py-2">{formatKWD(p.price)}</td>
                  <td className="py-2">{p.wholesale_price != null ? formatKWD(p.wholesale_price) : '—'}</td>
                  <td className="py-2">{p.stock}</td>
                  <td className="py-2">{p.featured ? '✓' : ''}</td>
                  <td className="py-2 flex gap-2">
                     <Button onClick={() => { setEditId(p.id); setEditData({ sku: p.sku, name_en: p.name_en, name_ar: p.name_ar, price: p.price, wholesale_price: p.wholesale_price, stock: p.stock, featured: p.featured, description_ar: p.description_ar || '', description_en: p.description_en || '', images: p.images || '' }); setShowMoreEdit(false) }} variant="ghost">{i18n.t('Edit')}</Button>
                    <Button onClick={() => confirmDelete(p.id)} variant="ghost">{i18n.t('Delete')}</Button>
                  </td>
                </tr>
              )
            ))}
          </tbody>
        </table>
      </div>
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
    </div>
  )
}
