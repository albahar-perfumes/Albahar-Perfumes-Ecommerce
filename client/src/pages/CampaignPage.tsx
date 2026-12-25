import { useEffect, useLayoutEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import type { CampaignSnapshot } from '../../../server/lib/homepage'
import { HomeSectionView } from '../components/HomeSections'
import { Seo } from '../components/Seo'
import { useLocale } from '../contexts/LocaleContext'
import { HttpError } from '../lib/api/core'
import { getCampaignPage, pageImage, type HomeProduct } from '../lib/api/homepage'
import { NotFoundPage } from './NotFoundPage'
import './home.css'

export function CampaignPage() {
  const { slug = '' } = useParams()
  return <Campaign key={slug} slug={slug} />
}

function Campaign({ slug }: { slug: string }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  // React replaces this element on the first render. Later visits ask the server. Null means the page does not exist.
  const [page, setPage] = useState(() => {
    const json = document.getElementById('published-page')?.textContent
    const snapshot = json ? JSON.parse(json) as CampaignSnapshot<HomeProduct> : null
    return snapshot?.slug === slug ? snapshot.page : undefined
  })
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (page !== undefined || failed) return
    const ac = new AbortController()
    getCampaignPage(slug, ac.signal).then(setPage).catch((error: unknown) => {
      if (ac.signal.aborted) return
      if (error instanceof HttpError && error.status === 404) setPage(null)
      else setFailed(true)
    })
    return () => ac.abort()
  }, [slug, page, failed])

  // The first response carries this page's search tags. Seo has added its own by now, and they follow the language and the route.
  useLayoutEffect(() => document.querySelectorAll('[data-served]').forEach(tag => tag.remove()), [])

  if (page === null) return <NotFoundPage />
  if (!page) return <div className="min-h-[100dvh]" aria-busy={!failed}>
    {failed && <>
      <Seo title={i18n.t('Failed to load data')} />
      <p role="alert" className="px-4 py-24 text-center">{i18n.t('Failed to load data')}{' '}
        <button type="button" className="min-h-11 min-w-11 underline" onClick={() => setFailed(false)}>{i18n.t('Retry')}</button></p>
    </>}
  </div>
  const { sections, target, search } = page
  const title = search.title[locale]
  const site = import.meta.env.VITE_SITE_URL || 'https://albaharperfumes.com'
  const url = `${site}/p/${slug}`
  return <>
    <Seo title={title} exact description={search.description[locale].trim()} image={site + pageImage(sections)} />
    <link rel="alternate" hrefLang="en" href={`${url}?lang=en`} />
    <link rel="alternate" hrefLang="ar" href={`${url}?lang=ar`} />
    <link rel="alternate" hrefLang="x-default" href={url} />
    {sections.length ? <div className="home-page">
      {!sections.some(section => section.type === 'hero') && <h1 className="sr-only">{title}</h1>}
      {sections.map((section, index) => <HomeSectionView key={index} section={section} locale={locale} initialTarget={index === 0 ? target : undefined} />)}
    </div> : <div className="mx-auto max-w-md px-4 py-24 text-center wrap-anywhere">
      {/* A row can empty after publication, for example when a Sale ends. */}
      <h1 className="mb-6 font-display text-2xl font-semibold">{title}</h1>
      <Link to="/products" className="inline-flex min-h-11 items-center underline underline-offset-4">{i18n.t('Browse products')}</Link>
    </div>}
  </>
}
