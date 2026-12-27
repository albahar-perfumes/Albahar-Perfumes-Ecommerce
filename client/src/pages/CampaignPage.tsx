import { useEffect, useLayoutEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import type { CampaignSnapshot, HomeOpening } from '../../../server/lib/homepage'
import { HomeSectionView } from '../components/HomeSections'
import { Seo } from '../components/Seo'
import { removeServedTags } from '../lib/servedTags'
import { watchHomeReturn } from '../lib/shopNavigation'
import { useLocale } from '../contexts/LocaleContext'
import { HttpError } from '../lib/api/core'
import { getCampaignPage, pageImage, type HomeProduct, type HomeViewSection } from '../lib/api/homepage'
import { NotFoundPage } from './NotFoundPage'
import './home.css'

export function CampaignContent({ sections, title, target, preview }: {
  sections: HomeViewSection[]; title: string; target?: HomeOpening<HomeProduct>['target']; preview?: boolean
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  if (!sections.length) return <div className="mx-auto max-w-md px-4 py-24 text-center wrap-anywhere">
    {/* A row can empty after publication, for example when a Sale ends. */}
    <h1 className="mb-6 font-display text-2xl font-semibold">{title}</h1>
    <Link to="/products" className="inline-flex min-h-11 items-center underline underline-offset-4">{i18n.t('Browse products')}</Link>
  </div>
  return <div className="home-page">
    {!sections.some(section => section.type === 'hero') && <h1 className="sr-only">{title}</h1>}
    {sections.map((section, index) => <HomeSectionView key={index} section={section} locale={locale} preview={preview} initialTarget={index === 0 ? target : undefined} />)}
  </div>
}

export function CampaignPage() {
  // The server ignores letter case in a link too.
  const slug = useParams().slug?.toLowerCase() ?? ''
  return <Campaign key={slug} slug={slug} />
}

function Campaign({ slug }: { slug: string }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { key } = useLocation()
  useEffect(() => watchHomeReturn(key), [key])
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

  useLayoutEffect(removeServedTags, [])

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
  const path = `/p/${slug}`
  const url = site + path
  return <>
    <Seo title={title} exact path={path} description={search.description[locale].trim()} image={site + pageImage(sections)} />
    <link rel="alternate" hrefLang="en" href={`${url}?lang=en`} />
    <link rel="alternate" hrefLang="ar" href={`${url}?lang=ar`} />
    <link rel="alternate" hrefLang="x-default" href={url} />
    <CampaignContent sections={sections} title={title} target={target} />
  </>
}
