import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { i18n } from '@lingui/core'
import { useLingui } from '@lingui/react'
import { getBlogPost } from '../lib/api'
import { useLocale } from '../contexts/LocaleContext'
import { Seo } from '../components/Seo'
import { PageState } from '../components/PageState'
import { Button } from '../components/Button'
import type { BlogPost } from '../lib/types'

export function BlogPostPage() {
  useLingui()
  const { slug } = useParams()
  return slug ? <Article key={slug} slug={slug} /> : <PageState empty emptyMessage={i18n.t('Post not found')} />
}

function Article({ slug }: { slug: string }) {
  const { locale } = useLocale()
  const [post, setPost] = useState<BlogPost | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const ac = new AbortController()
    getBlogPost(slug, ac.signal).then((d) => {
      if (!ac.signal.aborted) setPost(d)
    }).catch(() => {
      if (!ac.signal.aborted) setError(i18n.t('Post not found'))
    }).finally(() => {
      if (!ac.signal.aborted) setLoading(false)
    })
    return () => ac.abort()
  }, [slug])

  if (loading) return <PageState loading />
  if (error) return <PageState error={error} />
  if (!post) return <PageState empty emptyMessage={i18n.t('Post not found')} />

  const title = locale === 'ar' ? post.title_ar : post.title_en
  const body = locale === 'ar' ? post.body_ar : post.body_en
  const excerpt = locale === 'ar' ? post.excerpt_ar : post.excerpt_en
  const seoTitle = locale === 'ar' ? (post.meta_title_ar || post.title_ar) : (post.meta_title_en || post.title_en)
  const seoDescription = locale === 'ar' ? (post.meta_description_ar || post.excerpt_ar || '') : (post.meta_description_en || post.excerpt_en || '')

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 sm:py-16">
      <Seo title={seoTitle} description={seoDescription?.slice(0, 160)} image={post.image_url || undefined} />
      <Link to="/blog" className="text-sm text-primary hover:underline mb-6 inline-block">&larr; {i18n.t('Back to Blog')}</Link>
      <article>
        <h1 className="text-2xl sm:text-3xl font-semibold font-display mb-3">{title}</h1>
        <p className="text-sm text-ink-dim mb-6">{new Date(post.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}</p>
        {post.image_url && (
          <img src={post.image_url} alt={title} className="w-full rounded-lg mb-6" loading="lazy" />
        )}
        {excerpt && (
          <p className="text-lg text-ink-dim mb-6 leading-relaxed italic">{excerpt}</p>
        )}
        <div className="prose prose-sm sm:prose max-w-none text-ink leading-relaxed whitespace-pre-line break-words">
          {body}
        </div>
      </article>
      <div className="mt-12 text-center">
        <Link to="/blog">
          <Button variant="outline">{i18n.t('Back to Blog')}</Button>
        </Link>
      </div>
    </div>
  )
}

export default BlogPostPage
