import { useState, useEffect } from 'react'
import { i18n } from '@lingui/core'
import { useLingui } from '@lingui/react'
import { getAdminBlogPosts, createAdminBlogPost, updateAdminBlogPost, deleteAdminBlogPost } from '../../lib/api'
import { Seo } from '../../components/Seo'
import { PageState } from '../../components/PageState'
import { Input, Textarea } from '../../components/Input'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import type { BlogPost } from '../../lib/types'
import { useFailedSaveFocus } from '../../hooks/useInlineEditor'
import { useUnsavedChanges } from './useUnsavedChanges'

const EMPTY = { title_ar: '', title_en: '', excerpt_ar: '', excerpt_en: '', body_ar: '', body_en: '', image_url: '', meta_title_ar: '', meta_title_en: '', meta_description_ar: '', meta_description_en: '', published: false }

const formOf = (p: BlogPost): typeof EMPTY => ({ title_en: p.title_en, title_ar: p.title_ar, excerpt_en: p.excerpt_en || '', excerpt_ar: p.excerpt_ar || '', body_en: p.body_en, body_ar: p.body_ar, image_url: p.image_url || '', meta_title_en: p.meta_title_en || '', meta_title_ar: p.meta_title_ar || '', meta_description_en: p.meta_description_en || '', meta_description_ar: p.meta_description_ar || '', published: !!p.published })

export function AdminBlog() {
  useLingui()
  const [posts, setPosts] = useState<BlogPost[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [editId, setEditId] = useState<number | null>(null)
  // The form as it opened.
  const [opened, setOpened] = useState(EMPTY)
  const unsaved = showForm && (Object.keys(EMPTY) as (keyof typeof EMPTY)[]).some(key => form[key] !== opened[key])
  const { dialog, ask } = useUnsavedChanges(unsaved)
  const [saving, setSaving] = useState(false)
  const title = useFailedSaveFocus(!!error, saving)
  const [deleteId, setDeleteId] = useState<number | null>(null)
  const [deleting, setDeleting] = useState(false)

  const [revision, setRevision] = useState(0)
  function load() {
    setLoading(true)
    setError('')
    setRevision(n => n + 1)
  }
  useEffect(() => {
    const ac = new AbortController()
    getAdminBlogPosts(ac.signal)
      .then((d) => { if (!ac.signal.aborted) setPosts(d) })
      .catch((e) => { if (!ac.signal.aborted) setError(e instanceof Error ? e.message : i18n.t('Failed to load posts')) })
      .finally(() => { if (!ac.signal.aborted) setLoading(false) })
    return () => ac.abort()
  }, [revision])

  function save() {
    if (!form.title_ar || !form.title_en || !form.body_ar || !form.body_en) {
      setError(i18n.t('Title and body in both languages are required'))
      return
    }
    setError('')
    setSaving(true)
    const data = { ...form, published: form.published ? 1 : 0 } as Partial<BlogPost>
    const action = editId
      ? updateAdminBlogPost(editId, data)
      : createAdminBlogPost(data)
    action.then(() => {
      setShowForm(false)
      setEditId(null)
      setForm(EMPTY)
      load()
    }).catch((e) => setError(e instanceof Error ? e.message : i18n.t('Save failed'))).finally(() => setSaving(false))
  }

  function remove() {
    if (!deleteId) return
    setDeleteId(null)
    setDeleting(true)
    deleteAdminBlogPost(deleteId).then(load).catch((e) => setError(e instanceof Error ? e.message : i18n.t('Delete failed'))).finally(() => setDeleting(false))
  }

  return (
    <div>
      <Seo title={i18n.t('Manage Blog')} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-semibold">{i18n.t('Blog Posts')}</h1>
        <Button disabled={saving} onClick={() => { setShowForm(!showForm); if (!showForm) { setEditId(null); setForm(EMPTY); setOpened(EMPTY); setError('') } }}>
          {showForm ? i18n.t('Cancel') : i18n.t('New Post')}
        </Button>
      </div>

      {error && <p className="mb-4 text-sm text-destructive bg-error-subtle px-3 py-2 rounded-lg">{error}</p>}

      {showForm && (
        <fieldset disabled={saving} className="min-w-0 p-4 mb-6 rounded-xl border border-neutral-border space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Input ref={title} placeholder={i18n.t('Title (EN) *')} value={form.title_en} onChange={(e) => setForm({ ...form, title_en: e.target.value })} />
            <Input placeholder={i18n.t('Title (AR) *')} value={form.title_ar} onChange={(e) => setForm({ ...form, title_ar: e.target.value })} />
            <Input placeholder={i18n.t('Excerpt (EN)')} value={form.excerpt_en} onChange={(e) => setForm({ ...form, excerpt_en: e.target.value })} />
            <Input placeholder={i18n.t('Excerpt (AR)')} value={form.excerpt_ar} onChange={(e) => setForm({ ...form, excerpt_ar: e.target.value })} />
            <Input placeholder={i18n.t('Image URL')} value={form.image_url} onChange={(e) => setForm({ ...form, image_url: e.target.value })} />
            <Input placeholder={i18n.t('Meta Title (EN)')} value={form.meta_title_en} onChange={(e) => setForm({ ...form, meta_title_en: e.target.value })} />
            <Input placeholder={i18n.t('Meta Title (AR)')} value={form.meta_title_ar} onChange={(e) => setForm({ ...form, meta_title_ar: e.target.value })} />
            <Input placeholder={i18n.t('Meta Description (EN)')} value={form.meta_description_en} onChange={(e) => setForm({ ...form, meta_description_en: e.target.value })} />
            <Input placeholder={i18n.t('Meta Description (AR)')} value={form.meta_description_ar} onChange={(e) => setForm({ ...form, meta_description_ar: e.target.value })} />
          </div>
          <Textarea placeholder={i18n.t('Body (EN) *')} value={form.body_en} onChange={(e) => setForm({ ...form, body_en: e.target.value })} className="min-h-[150px] resize-y" />
          <Textarea placeholder={i18n.t('Body (AR) *')} value={form.body_ar} onChange={(e) => setForm({ ...form, body_ar: e.target.value })} className="min-h-[150px] resize-y" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.published} onChange={(e) => setForm({ ...form, published: e.target.checked })} />
            {i18n.t('Published')}
          </label>
          <Button onClick={save}>{editId ? i18n.t('Update Post') : i18n.t('Create Post')}</Button>
        </fieldset>
      )}

      <PageState loading={loading} error={error} empty={!loading && !error && posts.length === 0} emptyMessage={i18n.t('No posts yet')}>
        <div className="space-y-3">
          {posts.map((p) => (
            <div key={p.id} className="border border-neutral-border rounded-lg p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-semibold">{p.title_en}</h3>
                  <p className="text-sm text-ink-dim">{p.title_ar}</p>
                  <p className="text-xs text-ink-dim mt-1">
                    {p.slug} &middot; {new Date(p.created_at).toLocaleDateString()}
                    {p.published ? <span className="text-success ml-2">{i18n.t('Published')}</span> : <span className="text-ink-dim ml-2">{i18n.t('Draft')}</span>}
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <Button variant="ghost" disabled={saving} onClick={() => ask(unsaved, () => { setEditId(p.id); setForm(formOf(p)); setOpened(formOf(p)); setShowForm(true) })}>{i18n.t('Edit')}</Button>
                  <Button variant="ghost" aria-disabled={deleting || undefined} onClick={() => { if (!deleting) setDeleteId(p.id) }} className="text-destructive aria-disabled:opacity-60">{i18n.t('Delete')}</Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </PageState>

      {dialog}
      {deleteId && (
        <ConfirmDialog
          message={i18n.t('Delete this post?')}
          onConfirm={remove}
          onCancel={() => setDeleteId(null)}
        />
      )}
    </div>
  )
}

export default AdminBlog
