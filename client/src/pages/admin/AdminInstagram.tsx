import { useEffect, useState, useCallback } from 'react'
import { getAdminInstagramPosts, saveAdminInstagramPosts, deleteAdminInstagramPost, updateAdminInstagramPostThumbnail } from '../../lib/api'
import type { InstagramPost } from '../../lib/types'
import { useLingui } from '@lingui/react'
import { Seo } from '../../components/Seo'
import { Button } from '../../components/Button'
import { PageState } from '../../components/PageState'
import { i18n } from '@lingui/core'

export function AdminInstagram() {
  useLingui()
  const [posts, setPosts] = useState<InstagramPost[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [saveErrors, setSaveErrors] = useState<string[]>([])
  const [manualUrl, setManualUrl] = useState<Record<number, string>>({})
  const [savingManual, setSavingManual] = useState<Record<number, boolean>>({})

  const load = useCallback(() => {
    setLoading(true)
    getAdminInstagramPosts()
      .then(setPosts)
      .catch((e) => {
        if (e?.name === 'AbortError') return
        setError(e instanceof Error ? e.message : (i18n.t('Failed to load Instagram posts')))
      })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  async function handleSave() {
    const urls = urlInput
      .split('\n')
      .map((l) => l.replace(/[[\]"']/g, '').trim())
      .filter((l) => l.includes('instagram.com') && l.includes('/p/'))
    if (urls.length === 0) {
      setError(i18n.t('Paste at least one valid Instagram post URL'))
      return
    }
    setSaving(true)
    setError('')
    setSaveErrors([])
    try {
      const result = await saveAdminInstagramPosts(urls.slice(0, 12))
      setPosts(result.posts)
      if (result.errors) setSaveErrors(result.errors)
      setUrlInput('')
    } catch (e: any) {
      setError(e instanceof Error ? e.message : (i18n.t('Failed to save Instagram posts')))
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id: number) {
    try {
      await deleteAdminInstagramPost(id)
      setPosts((prev) => prev.filter((p) => p.id !== id))
    } catch (e: any) {
      setError(e instanceof Error ? e.message : (i18n.t('Failed to delete post')))
    }
  }

  async function handleManualThumbnail(id: number) {
    const url = manualUrl[id]?.trim()
    if (!url) return
    setSavingManual((prev) => ({ ...prev, [id]: true }))
    try {
      const updated = await updateAdminInstagramPostThumbnail(id, url)
      setPosts((prev) => prev.map((p) => (p.id === id ? updated : p)))
      setManualUrl((prev) => { const n = { ...prev }; delete n[id]; return n })
    } catch (e: any) {
      setError(e instanceof Error ? e.message : (i18n.t('Failed to update thumbnail')))
    } finally {
      setSavingManual((prev) => ({ ...prev, [id]: false }))
    }
  }

  return (
    <div>
      <Seo title={i18n.t('Manage Instagram Feed')} />
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">{i18n.t('Instagram Feed')}</h1>
      </div>

      <div className="mb-8 p-4 border border-border rounded-lg">
        <label className="block text-sm font-medium mb-2">
          {i18n.t('Paste Instagram post URLs here (one per line, max 12)')}
        </label>
        <p className="text-xs text-ink-dim mb-3">
          {i18n.t('e.g. https://www.instagram.com/p/ABC123/ — the system will fetch the thumbnail automatically')}
        </p>
        <textarea
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          rows={6}
          className="w-full border border-border rounded-lg p-3 text-sm bg-white dark:bg-bg resize-none"
          placeholder="https://www.instagram.com/p/ABC123/"
        />
        <div className="flex items-center gap-3 mt-3">
          <Button onClick={handleSave} disabled={saving}>
            {saving ? i18n.t('Fetching...') : i18n.t('Fetch & Save')}
          </Button>
          <span className="text-xs text-ink-dim">
            {i18n.t('New posts will be added to the top. Oldest posts removed if total exceeds 12.')}
          </span>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 text-sm rounded-lg">
          {error}
        </div>
      )}

      {saveErrors.length > 0 && (
        <div className="mb-4 p-3 bg-yellow-50 dark:bg-yellow-900/20 text-yellow-700 dark:text-yellow-300 text-sm rounded-lg">
          <p className="font-medium mb-1">{i18n.t('Some URLs could not be fetched:')}</p>
          <ul className="list-disc list-inside">
            {saveErrors.map((e, i) => <li key={i}>{e}</li>)}
          </ul>
        </div>
      )}

      <PageState
        loading={loading}
        empty={!loading && posts.length === 0}
        emptyMessage={i18n.t('No Instagram posts configured. Add URLs above to show your feed.')}
      >
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {posts.map((post) => (
            <div key={post.id} className="relative group aspect-square overflow-hidden bg-gray-100 rounded-lg border border-border">
              {post.thumbnail_url ? (
                <img
                  src={post.thumbnail_url}
                  alt=""
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-purple-500 via-pink-500 to-orange-400">
                  <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="opacity-80">
                    <rect x="2" y="2" width="20" height="20" rx="5" ry="5"/>
                    <circle cx="12" cy="12" r="5"/>
                    <circle cx="17.5" cy="6.5" r="0.5" fill="white"/>
                  </svg>
                </div>
              )}
              {!post.thumbnail_url && (
                <div className="absolute bottom-0 left-0 right-0 p-2 bg-gradient-to-t from-black/60 to-transparent">
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={manualUrl[post.id] ?? ''}
                      onChange={(e) => setManualUrl((prev) => ({ ...prev, [post.id]: e.target.value }))}
                      placeholder={i18n.t('Image URL')}
                      className="flex-1 text-xs px-2 py-1 rounded border border-white/30 bg-white/90 text-black placeholder-gray-500"
                    />
                    <button
                      onClick={() => handleManualThumbnail(post.id)}
                      disabled={savingManual[post.id]}
                      className="text-xs px-2 py-1 rounded bg-white/90 text-black font-medium hover:bg-white disabled:opacity-50"
                    >
                      {i18n.t('Save')}
                    </button>
                  </div>
                </div>
              )}
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors flex items-end p-2">
                <p className="text-white text-xs truncate opacity-0 group-hover:opacity-100 transition-opacity">
                  {post.caption
                    ? post.caption.length > 80
                      ? post.caption.slice(0, 80) + '…'
                      : post.caption
                    : i18n.t('View on Instagram')}
                </p>
              </div>
              <button
                onClick={() => handleDelete(post.id)}
                className="absolute top-2 right-2 bg-red-600 text-white text-xs px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-700"
              >
                {i18n.t('Delete')}
              </button>
            </div>
          ))}
        </div>
      </PageState>
    </div>
  )
}
