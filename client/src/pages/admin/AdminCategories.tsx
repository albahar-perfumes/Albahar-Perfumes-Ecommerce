import { Fragment, useState } from 'react'
import { getAdminCategories, createAdminCategory, updateAdminCategory, deleteAdminCategory, HttpError } from '../../lib/api'
import { useLocale } from '../../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { Seo } from '../../components/Seo'
import { Input } from '../../components/Input'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PageState } from '../../components/PageState'
import type { Category } from '../../lib/types'
import { i18n } from '@lingui/core'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { useFailedSaveFocus } from '../../hooks/useInlineEditor'
import { useUnsavedChanges } from './useUnsavedChanges'
import { focusIfLost } from './focusOnMount'

export function AdminCategories() {
  useLingui()
  const { locale } = useLocale()
  const { data: categories, loading, error: fetchError, reload: load } = useAdminFetch<Category[]>(getAdminCategories, [], i18n.t('Load failed'))
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ name_ar: '', name_en: '', slug: '', parent_id: '' })
  const [actionError, setActionError] = useState<string | { deletion: 'changed' | 'children' }>('')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState<'new' | 'row'>()
  const newName = useFailedSaveFocus(failed === 'new', saving)
  const rowName = useFailedSaveFocus(failed === 'row', saving)
  const [deleting, setDeleting] = useState<Category>()
  const [editData, setEditData] = useState<Omit<Category, 'id'> & { original: Category }>()
  const [conflict, setConflict] = useState(false)
  const edited = !!editData && (['name_ar', 'name_en', 'slug', 'parent_id'] as const).some(key => editData[key] !== editData.original[key])
  const { dialog, ask } = useUnsavedChanges(edited || (showForm && Object.values(form).some(Boolean)))

  function parentOptions(categoryId?: number) {
    const parents = new Map(categories?.map(c => [c.id, c.parent_id]))
    return categories?.map(c => {
      const seen = new Set<number>()
      let id: number | null | undefined = c.id
      while (id != null && id !== categoryId && !seen.has(id)) {
        seen.add(id)
        id = parents.get(id)
      }
      // Keep an invalid saved parent visible until staff choose a replacement.
      return <option key={c.id} value={c.id} disabled={id !== null}>{locale === 'ar' ? c.name_ar : c.name_en}</option>
    })
  }

  function getParentName(id: number): string {
    const parent = categories?.find((p) => p.id === id)
    if (!parent) return String(id)
    return locale === 'ar' ? parent.name_ar : parent.name_en
  }

  function createCat() {
    if (!form.name_ar || !form.name_en || !form.slug) {
      setActionError(i18n.t('Name (EN), Name (AR), and Slug are required'))
      return
    }
    setActionError('')
    setFailed(undefined)
    setSaving(true)
    createAdminCategory({
      name_ar: form.name_ar,
      name_en: form.name_en,
      slug: form.slug,
      parent_id: form.parent_id ? Number(form.parent_id) : undefined,
    }).then(() => {
      setShowForm(false)
      setForm({ name_ar: '', name_en: '', slug: '', parent_id: '' })
      setActionError('')
      load()
    }).catch((e) => { setFailed('new'); setActionError(e instanceof Error ? e.message : (i18n.t('Creation failed'))) }).finally(() => setSaving(false))
  }

  function edit(category: Category) {
    const { name_ar, name_en, slug, parent_id } = category
    setEditData({ name_ar, name_en, slug, parent_id, original: category })
    setConflict(false)
  }

  function closeEdit() {
    setEditData(undefined)
    setConflict(false)
    if (conflict) load()
  }

  function saveEdit() {
    if (!editData || conflict) return
    if (!editData.name_ar || !editData.name_en || !editData.slug) {
      setActionError(i18n.t('Name (EN), Name (AR), and Slug are required'))
      return
    }
    setActionError('')
    setFailed(undefined)
    setSaving(true)
    updateAdminCategory(editData.original.id, editData).then(() => {
      setEditData(undefined)
      load()
    }).catch((e) => {
      setFailed('row')
      if (e instanceof HttpError && e.status === 409) setConflict(true)
      else setActionError(e instanceof Error ? e.message : i18n.t('Update failed'))
    }).finally(() => setSaving(false))
  }

  async function confirmDelete(category: Category) {
    setDeleting(undefined)
    setActionError('')
    setSaving(true)
    try {
      await deleteAdminCategory(category)
      load()
    } catch (e) {
      if (e instanceof HttpError && e.status === 409) {
        setActionError({ deletion: e.message === 'CATEGORY_CHANGED' ? 'changed' : 'children' })
        load()
      } else setActionError(i18n.t('Delete failed'))
    } finally { setSaving(false) }
  }

  return (
    <div>
      <Seo title={i18n.t('Manage Categories')} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-semibold">{i18n.t('Categories')}</h1>
        <Button disabled={saving} onClick={() => { setShowForm(!showForm); if (!showForm) { setForm({ name_ar: '', name_en: '', slug: '', parent_id: '' }) } }}>{showForm ? (i18n.t('Cancel')) : (i18n.t('Add Category'))}</Button>
      </div>

      {actionError && <p role="alert" className="text-destructive mb-3" tabIndex={-1} ref={typeof actionError === 'string' ? undefined : focusIfLost}>
        {typeof actionError === 'string' ? actionError : actionError.deletion === 'changed'
          ? i18n.t('This category changed. Review its details before deleting it.')
          : i18n.t('Move child categories before deleting their parent.')}
      </p>}
      {conflict && <p role="alert" className="text-destructive mb-3">
        {i18n.t('Another editor saved changes. Reload to open the latest version.')} {i18n.t('Unsaved changes will be lost.')}{' '}
        <button type="button" className="admin-link" disabled={saving} onClick={() => ask(edited, closeEdit)}>{i18n.t('Reload')}</button>
      </p>}

      {showForm && (
        <fieldset disabled={saving} className="min-w-0 p-4 mb-6 rounded-xl border border-neutral-border space-y-3 max-w-md">
          <Input ref={newName} type="text" placeholder={i18n.t('Name (EN) *')} value={form.name_en} onChange={(e) => setForm({ ...form, name_en: e.target.value })} />
          <Input type="text" placeholder={i18n.t('Name (AR) *')} value={form.name_ar} onChange={(e) => setForm({ ...form, name_ar: e.target.value })} />
          <Input type="text" placeholder={i18n.t('Slug * (e.g. musk-oils)')} value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
            <select value={form.parent_id} onChange={(e) => setForm({ ...form, parent_id: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-neutral-border bg-white dark:bg-surface-raised text-sm">
              <option value="">{i18n.t('No parent')}</option>
              {parentOptions()}
            </select>
          <Button onClick={createCat}>{i18n.t('Create')}</Button>
        </fieldset>
      )}

      <PageState loading={loading} error={fetchError} empty={!loading && (categories || []).length === 0}>
      <fieldset disabled={saving} className="min-w-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-neutral-border text-start">
              <th className="pb-2 font-semibold">{i18n.t('ID')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Name (EN)')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Name (AR)')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Slug')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Parent')}</th>
              <th className="pb-2 font-semibold">{i18n.t('Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {(categories || []).map((c) => (
              editData?.original.id === c.id ? (
                <Fragment key={c.id}>
                  <tr className="border-b border-neutral-subtle">
                    <td className="py-2 text-xs font-mono">{c.id}</td>
                    <td className="py-2"><Input ref={rowName} type="text" value={editData.name_en || ''} onChange={(e) => setEditData({ ...editData, name_en: e.target.value })} /></td>
                    <td className="py-2"><Input type="text" value={editData.name_ar || ''} onChange={(e) => setEditData({ ...editData, name_ar: e.target.value })} /></td>
                    <td className="py-2"><Input type="text" readOnly={editData.original.slug === 'services'} value={editData.slug || ''} onChange={(e) => setEditData({ ...editData, slug: e.target.value })} /></td>
                    <td className="py-2">
                      <select value={editData.parent_id ?? ''} onChange={(e) => setEditData({ ...editData, parent_id: e.target.value ? Number(e.target.value) : null })} className="w-full px-2 py-1 rounded-lg border border-neutral-border bg-white dark:bg-surface-raised text-sm">
                        <option value="">{i18n.t('No parent')}</option>
                        {parentOptions(c.id)}
                      </select>
                    </td>
                    <td className="py-2 flex gap-2">
                      <Button disabled={conflict} onClick={saveEdit}>{i18n.t('Save')}</Button>
                      <Button onClick={closeEdit} variant="ghost">{i18n.t('Cancel')}</Button>
                    </td>
                  </tr>
                </Fragment>
              ) : (
                <tr key={c.id} className="border-b border-neutral-subtle">
                  <td className="py-2 text-xs font-mono">{c.id}</td>
                  <td className="py-2">{c.name_en}</td>
                  <td className="py-2">{c.name_ar}</td>
                  <td className="py-2 font-mono text-xs">{c.slug}</td>
                  <td className="py-2">{c.parent_id ? getParentName(c.parent_id) : (i18n.t('—'))}</td>
                  <td className="py-2 flex gap-2">
                    <Button onClick={() => ask(edited, () => edit(c))} variant="ghost">{i18n.t('Edit')}</Button>
                    <Button onClick={() => setDeleting(c)} variant="ghost">{i18n.t('Delete')}</Button>
                  </td>
                </tr>
              )
            ))}
          </tbody>
        </table>
      </fieldset>
      </PageState>
      {dialog}
      {deleting && (
        <ConfirmDialog
          message={i18n.t('Delete {name}? Products in it will lose their category.', { name: locale === 'ar' ? deleting.name_ar : deleting.name_en })}
          onConfirm={() => confirmDelete(deleting)}
          onCancel={() => setDeleting(undefined)}
        />
      )}
    </div>
  )
}

export default AdminCategories
