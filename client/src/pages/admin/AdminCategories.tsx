import { Fragment, useEffect, useState, useCallback } from 'react'
import { getAdminCategories, createAdminCategory, updateAdminCategory, deleteAdminCategory } from '../../lib/api'
import { useLocale } from '../../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { Seo } from '../../components/Seo'
import { Input } from '../../components/Input'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import type { Category } from '../../lib/types'
import { i18n } from '@lingui/core'

export function AdminCategories() {
  useLingui()
  const { locale } = useLocale()
  const [categories, setCategories] = useState<Category[]>([])
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ name_ar: '', name_en: '', slug: '', parent_id: '' })
  const [error, setError] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [editId, setEditId] = useState<number | null>(null)
  const [editData, setEditData] = useState<Partial<Category>>({})

  const load = useCallback(() => {
    getAdminCategories().then(setCategories).catch((e) => {
      if (e?.name === 'AbortError') return
      setError(e instanceof Error ? e.message : (i18n.t('Load failed')))
    })
  }, [])

  useEffect(() => { load() }, [load])

  function createCat() {
    if (!form.name_ar || !form.name_en || !form.slug) {
      setError(i18n.t('Name (EN), Name (AR), and Slug are required'))
      return
    }
    setError('')
    createAdminCategory({
      name_ar: form.name_ar,
      name_en: form.name_en,
      slug: form.slug,
      parent_id: form.parent_id ? Number(form.parent_id) : undefined,
    }).then(() => {
      setShowForm(false)
      setForm({ name_ar: '', name_en: '', slug: '', parent_id: '' })
      setError('')
      load()
    }).catch((e) => setError(e instanceof Error ? e.message : (i18n.t('Creation failed'))))
  }

  function saveEdit() {
    if (editId == null) return
    setError('')
    updateAdminCategory(editId, {
      name_ar: editData.name_ar || '',
      name_en: editData.name_en || '',
      slug: editData.slug || '',
      parent_id: editData.parent_id ?? null,
    }).then(() => {
      setEditId(null)
      setEditData({})
      load()
    }).catch((e) => setError(e instanceof Error ? e.message : (i18n.t('Update failed'))))
  }

  function confirmDelete(id: number) {
    setConfirmDeleteId(id)
  }

  return (
    <div>
      <Seo title={i18n.t('Manage Categories')} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">{i18n.t('Categories')}</h1>
        <Button onClick={() => { setShowForm(!showForm); if (!showForm) { setForm({ name_ar: '', name_en: '', slug: '', parent_id: '' }); setError('') } }}>{showForm ? (i18n.t('Cancel')) : (i18n.t('Add Category'))}</Button>
      </div>

      {error && <p className="mb-4 text-sm text-destructive bg-red-50 px-3 py-2 rounded-lg">{error}</p>}

      {showForm && (
        <div className="p-4 mb-6 rounded-xl border border-gray-200 space-y-3 max-w-md">
          <Input type="text" placeholder={i18n.t('Name (EN) *')} value={form.name_en} onChange={(e) => setForm({ ...form, name_en: e.target.value })} />
          <Input type="text" placeholder={i18n.t('Name (AR) *')} value={form.name_ar} onChange={(e) => setForm({ ...form, name_ar: e.target.value })} />
          <Input type="text" placeholder={i18n.t('Slug * (e.g. musk-oils)')} value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
            <select value={form.parent_id} onChange={(e) => setForm({ ...form, parent_id: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white dark:bg-surface-raised text-sm">
              <option value="">{i18n.t('No parent')}</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{locale === 'ar' ? c.name_ar : c.name_en}</option>)}
            </select>
          <Button onClick={createCat}>{i18n.t('Create')}</Button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-start">
              <th className="pb-2 font-semibold">{i18n.t('ID')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Name (EN)')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Name (AR)')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Slug')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Parent')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {categories.map((c) => (
              editId === c.id ? (
                <Fragment key={c.id}>
                  <tr className="border-b border-gray-100">
                    <td className="py-2 text-xs font-mono">{c.id}</td>
                    <td className="py-2"><Input type="text" value={editData.name_en || ''} onChange={(e) => setEditData({ ...editData, name_en: e.target.value })} /></td>
                    <td className="py-2"><Input type="text" value={editData.name_ar || ''} onChange={(e) => setEditData({ ...editData, name_ar: e.target.value })} /></td>
                    <td className="py-2"><Input type="text" value={editData.slug || ''} onChange={(e) => setEditData({ ...editData, slug: e.target.value })} /></td>
                    <td className="py-2">
                      <select value={editData.parent_id ?? ''} onChange={(e) => setEditData({ ...editData, parent_id: e.target.value ? Number(e.target.value) : null })} className="w-full px-2 py-1 rounded-lg border border-gray-200 bg-white dark:bg-surface-raised text-sm">
                        <option value="">{i18n.t('No parent')}</option>
                        {categories.map((p) => <option key={p.id} value={p.id}>{locale === 'ar' ? p.name_ar : p.name_en}</option>)}
                      </select>
                    </td>
                    <td className="py-2 flex gap-2">
                      <Button onClick={saveEdit}>{i18n.t('Save')}</Button>
                      <Button onClick={() => { setEditId(null); setEditData({}) }} variant="ghost">{i18n.t('Cancel')}</Button>
                    </td>
                  </tr>
                </Fragment>
              ) : (
                <tr key={c.id} className="border-b border-gray-100">
                  <td className="py-2 text-xs font-mono">{c.id}</td>
                  <td className="py-2">{c.name_en}</td>
                  <td className="py-2">{c.name_ar}</td>
                  <td className="py-2 font-mono text-xs">{c.slug}</td>
                  <td className="py-2">{c.parent_id ? (locale === 'ar' ? categories.find((p) => p.id === c.parent_id)?.name_ar || c.parent_id : categories.find((p) => p.id === c.parent_id)?.name_en || c.parent_id) : (i18n.t('—'))}</td>
                  <td className="py-2 flex gap-2">
                    <Button onClick={() => { setEditId(c.id); setEditData({ name_ar: c.name_ar, name_en: c.name_en, slug: c.slug, parent_id: c.parent_id }) }} variant="ghost">{i18n.t('Edit')}</Button>
                    <Button onClick={() => confirmDelete(c.id)} variant="ghost">{i18n.t('Delete')}</Button>
                  </td>
                </tr>
              )
            ))}
          </tbody>
        </table>
      </div>
      {confirmDeleteId != null && (
        <ConfirmDialog
          message={i18n.t('Delete this category? Products in it will lose their category.')}
          onConfirm={() => {
            setError('')
            deleteAdminCategory(confirmDeleteId).then(load).catch((e) => setError(e instanceof Error ? e.message : (i18n.t('Delete failed'))))
            setConfirmDeleteId(null)
          }}
          onCancel={() => setConfirmDeleteId(null)}
        />
      )}
    </div>
  )
}
