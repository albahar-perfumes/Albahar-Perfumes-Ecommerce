import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { i18n } from '@lingui/core'
import { useLingui } from '@lingui/react'
import { getBlogPost } from '../lib/api'
import { isoTime, shopDate } from '../lib/shopDate'
import { useLocale } from '../contexts/LocaleContext'
import { Seo } from '../components/Seo'
import { Skeleton } from '../components/Skeleton'
import { ShopIcon } from '../components/shop/ShopIcon'
import { PageHead } from '../components/shop/ShopPage'
import type { BlogPost } from '../lib/types'

export function BlogPostPage() {
  useLingui()
  const { slug = '' } = useParams()
  return <Article key={slug} slug={slug} />
}

function Article({ slug }: { slug: string }) {
  const { locale } = useLocale()
  // Undefined while loading and null when the post cannot be shown.
  const [post, setPost] = useState<BlogPost | null>()

  useEffect(() => {
    const ac = new AbortController()
    getBlogPost(slug, ac.signal).then((d) => {
      if (!ac.signal.aborted) setPost(d)
    }).catch(() => {
      if (!ac.signal.aborted) setPost(null)
    })
    return () => ac.abort()
  }, [slug])

  const back = <Link to="/blog" className="shop-link shop-back"><ShopIcon name="arrow" />{i18n.t('Back to Blog')}</Link>

  if (post === undefined) return (
    <div className="shop-page shop-article">
      {back}
      <p role="status" className="sr-only">{i18n.t('Loading...')}</p>
      <div aria-hidden="true">
        <div className="shop-head"><div><div className="shop-title-shape"><Skeleton /><Skeleton /></div><p><Skeleton /></p></div></div>
        <span className="shop-photo" />
        <div className="shop-prose">{[1, 2, 3, 4].map(i => <Skeleton key={i} />)}</div>
      </div>
    </div>
  )
  if (!post) return <div className="shop-page shop-article">{back}<PageHead title={<span role="alert">{i18n.t('Post not found')}</span>} /></div>

  const title = locale === 'ar' ? post.title_ar : post.title_en
  const body = locale === 'ar' ? post.body_ar : post.body_en
  const excerpt = locale === 'ar' ? post.excerpt_ar : post.excerpt_en
  const seoTitle = locale === 'ar' ? (post.meta_title_ar || post.title_ar) : (post.meta_title_en || post.title_en)
  const seoDescription = locale === 'ar' ? (post.meta_description_ar || post.excerpt_ar || '') : (post.meta_description_en || post.excerpt_en || '')

  return (
    <article className="shop-page shop-article">
      <Seo title={seoTitle} description={seoDescription?.slice(0, 160)} image={post.image_url || undefined} />
      {back}
      <PageHead title={title} intro={<time dateTime={isoTime(post.created_at)}>{shopDate(post.created_at, locale)}</time>} />
      {post.image_url && <span className="shop-photo"><img src={post.image_url} alt="" fetchPriority="high" /></span>}
      <div className="shop-prose">
        {excerpt && <strong>{excerpt}</strong>}
        {body}
      </div>
    </article>
  )
}

export default BlogPostPage
