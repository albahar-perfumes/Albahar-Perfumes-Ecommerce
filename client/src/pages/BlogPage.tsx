import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { i18n } from '@lingui/core'
import { useLingui } from '@lingui/react'
import { getBlogPosts } from '../lib/api'
import { useLocale } from '../contexts/LocaleContext'
import { Seo } from '../components/Seo'
import { PageState } from '../components/PageState'
import type { BlogPost } from '../lib/types'

export function BlogPage() {
  useLingui()
  const { locale } = useLocale()
  const [posts, setPosts] = useState<BlogPost[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const abortedRef = useRef(false)

  useEffect(() => {
    abortedRef.current = false
    setLoading(true)
    getBlogPosts().then((d) => {
      if (!abortedRef.current) setPosts(d)
    }).catch(() => {
      if (!abortedRef.current) setError(i18n.t('Failed to load posts'))
    }).finally(() => {
      if (!abortedRef.current) setLoading(false)
    })
    return () => { abortedRef.current = true }
  }, [])

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 sm:py-16">
      <Seo title={i18n.t('Blog')} description={i18n.t('Latest articles and news from Al Bahar Perfumes')} />
      <h1 className="text-2xl sm:text-3xl font-semibold font-display mb-8 text-center">{i18n.t('Our Blog')}</h1>
      {/* Reserved height keeps the page from collapsing when posts load (or when there are none). */}
      <div className="min-h-[420px]">
        {loading ? (
          <div className="space-y-6" aria-hidden="true">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="border border-border rounded-lg p-4 sm:p-6">
                <div className="h-7 w-3/4 rounded animate-pulse bg-border/60 mb-2" />
                <div className="h-7 w-1/2 rounded animate-pulse bg-border/60 mb-2" />
                <div className="h-4 rounded animate-pulse bg-border/60 mb-1" />
                <div className="h-4 w-2/3 rounded animate-pulse bg-border/60 mb-3" />
                <div className="h-3 w-1/4 rounded animate-pulse bg-border/60" />
              </div>
            ))}
          </div>
        ) : (
          <PageState error={error} empty={posts.length === 0} emptyMessage={i18n.t('No posts yet')}>
            <div className="space-y-6">
              {posts.map((p) => (
                <Link key={p.id} to={`/blog/${p.slug}`} className="block border border-neutral-border rounded-lg p-4 sm:p-6 hover:border-primary transition-colors">
                  <h2 className="text-lg sm:text-xl font-semibold mb-2">{locale === 'ar' ? p.title_ar : p.title_en}</h2>
                  <p className="text-sm text-ink-dim line-clamp-2">{(locale === 'ar' ? p.excerpt_ar : p.excerpt_en) || (locale === 'ar' ? p.body_ar : p.body_en)?.slice(0, 200)}</p>
                  <p className="text-xs text-ink-dim mt-3">{new Date(p.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}</p>
                </Link>
              ))}
            </div>
          </PageState>
        )}
      </div>
    </div>
  )
}

export default BlogPage
