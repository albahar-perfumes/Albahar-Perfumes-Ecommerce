import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { i18n } from '@lingui/core'
import { useLingui } from '@lingui/react'
import { getBlogPosts } from '../lib/api'
import { isoTime, shopDate } from '../lib/shopDate'
import { useLocale } from '../contexts/LocaleContext'
import { Seo } from '../components/Seo'
import { Skeleton } from '../components/Skeleton'
import { FormError, PageHead } from '../components/shop/ShopPage'
import type { BlogPost } from '../lib/types'

export function BlogPage() {
  useLingui()
  const { locale } = useLocale()
  const [posts, setPosts] = useState<BlogPost[]>()
  const [error, setError] = useState('')

  useEffect(() => {
    const ac = new AbortController()
    getBlogPosts(ac.signal).then((d) => {
      if (!ac.signal.aborted) setPosts(d)
    }).catch(() => {
      if (!ac.signal.aborted) setError(i18n.t('Failed to load posts'))
    })
    return () => ac.abort()
  }, [])

  const summary = (post: BlogPost) => <>
    <time dateTime={isoTime(post.created_at)}>{shopDate(post.created_at, locale)}</time>
    <h2>{locale === 'ar' ? post.title_ar : post.title_en}</h2>
    <p>{(locale === 'ar' ? post.excerpt_ar : post.excerpt_en) || (locale === 'ar' ? post.body_ar : post.body_en)?.slice(0, 200)}</p>
  </>
  const [lead, ...rest] = posts ?? []

  return (
    <div className="shop-page">
      <Seo title={i18n.t('Blog')} description={i18n.t('Latest articles and news from Al Bahar Perfumes')} />
      <PageHead title={i18n.t('Our Blog')} />
      <div className="shop-list">
        {error ? <FormError>{error}</FormError> : !posts ? <>
          <p role="status" className="sr-only">{i18n.t('Loading...')}</p>
          <div className="shop-posts" aria-hidden="true">
            <div className="shop-lead"><span className="shop-photo" />{placeholder}</div>
            <ul>{[1, 2].map(i => <li key={i}><div>{placeholder}</div></li>)}</ul>
          </div>
        </> : !lead ? <p role="status">{i18n.t('No posts yet')}</p> : (
          <div className="shop-posts">
            <Link to={`/blog/${lead.slug}`} className="shop-lead">
              {lead.image_url && <span className="shop-photo"><img src={lead.image_url} alt="" fetchPriority="high" /></span>}
              {summary(lead)}
            </Link>
            {rest.length > 0 && <ul>{rest.map(post => <li key={post.id}><Link to={`/blog/${post.slug}`}>{summary(post)}</Link></li>)}</ul>}
          </div>
        )}
      </div>
    </div>
  )
}

const placeholder = <><time><Skeleton /></time><h2><Skeleton /></h2><p><Skeleton /></p></>

export default BlogPage
