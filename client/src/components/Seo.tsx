import { useLayoutEffect, useSyncExternalStore } from 'react'
import { Helmet } from 'react-helmet-async'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { removeServedTags, servedAsMissing, servedTagsMatch } from '../lib/servedTags'

interface SeoProps {
  title: string
  /** Shows the title as staff wrote it, without the store name. */
  exact?: boolean
  description?: string
  /** The page's own address, when the one in the address bar can be spelled differently. */
  path?: string
  image?: string
  jsonLd?: Record<string, unknown>
}

let mounted = 0
// The first render cannot know yet whether the page has its own tags.
let started = false
const listeners = new Set<() => void>()
function count(change: number) {
  mounted += change
  listeners.forEach(listener => listener())
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function Seo(props: SeoProps) {
  useLayoutEffect(() => {
    count(1)
    return () => count(-1)
  }, [])
  return <Tags {...props} />
}

/** The store's own search tags, for a page that has none yet: while it loads, or when it fails. */
export function SeoFallback() {
  const { i18n } = useLingui()
  const { pathname } = useLocation()
  const needed = useSyncExternalStore(subscribe, () => started && mounted === 0)
  useLayoutEffect(() => {
    started = true
    count(0)
  }, [])
  if (!needed) return null
  if (servedAsMissing(pathname)) return <Tags title={i18n.t('Not Found')} description={i18n.t('Page not found — {brand}', { brand: ALBAHAR_BRAND })} />
  if (servedTagsMatch(pathname, i18n.locale)) return null
  return <Tags title={i18n.t('Al Bahar Perfumes')} exact description={i18n.t('Premium oud, bakhoor, and perfume oils in Kuwait')} />
}

function Tags({ title, exact, description, path, image, jsonLd }: SeoProps) {
  const { i18n } = useLingui()
  const location = useLocation()
  const pathname = path ?? location.pathname
  // Each category is a page of its own at the catalogue's address.
  const category = pathname === '/products' && new URLSearchParams(location.search).get('category_slug')
  const address = category ? `${pathname}?category_slug=${encodeURIComponent(category)}` : pathname
  useLayoutEffect(removeServedTags, [location.pathname, i18n.locale])
  const brand = ALBAHAR_BRAND
  const fullTitle = exact ? title : `${title} — ${brand}`
  const siteUrl = import.meta.env.VITE_SITE_URL || 'https://albaharperfumes.com'
  const url = siteUrl + address
  const language = `${url}${category ? '&' : '?'}lang=`
  return (
    <Helmet>
      <title>{fullTitle}</title>
      {description && <meta name="description" content={description} />}
      <meta property="og:title" content={fullTitle} />
      {description && <meta property="og:description" content={description} />}
      {/* Helmet drops tags inside a fragment. */}
      {image && <meta property="og:image" content={image} />}
      {image && <meta name="twitter:card" content="summary_large_image" />}
      {image && <meta name="twitter:image" content={image} />}
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content={brand} />
      <meta property="og:url" content={url} />
      <link rel="canonical" href={url} />
      {/* A page that gives its own address adds these itself. */}
      {!path && <link rel="alternate" hrefLang="en" href={`${language}en`} />}
      {!path && <link rel="alternate" hrefLang="ar" href={`${language}ar`} />}
      {!path && <link rel="alternate" hrefLang="x-default" href={url} />}
      {jsonLd && (
        <script type="application/ld+json">
          {JSON.stringify(jsonLd)}
        </script>
      )}
    </Helmet>
  )
}
