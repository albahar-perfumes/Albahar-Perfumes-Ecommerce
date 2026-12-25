import { useLayoutEffect } from 'react'
import { Helmet } from 'react-helmet-async'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { removeServedTags } from '../lib/servedTags'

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

export function Seo({ title, exact, description, path, image, jsonLd }: SeoProps) {
  useLingui()
  const location = useLocation()
  const pathname = path ?? location.pathname
  // Each category is a page of its own at the catalogue's address.
  const category = pathname === '/products' && new URLSearchParams(location.search).get('category_slug')
  const address = category ? `${pathname}?category_slug=${encodeURIComponent(category)}` : pathname
  useLayoutEffect(removeServedTags, [location.pathname])
  const brand = ALBAHAR_BRAND
  const fullTitle = exact ? title : `${title} — ${brand}`
  const siteUrl = import.meta.env.VITE_SITE_URL || 'https://albaharperfumes.com'
  return (
    <Helmet>
      <title>{fullTitle}</title>
      {description && <meta name="description" content={description} />}
      <meta property="og:title" content={fullTitle} />
      {description && <meta property="og:description" content={description} />}
      {image && (
        <>
          <meta property="og:image" content={image} />
          <meta property="og:image:width" content="1200" />
          <meta property="og:image:height" content="630" />
          <meta name="twitter:card" content="summary_large_image" />
          <meta name="twitter:image" content={image} />
        </>
      )}
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content={brand} />
      <meta property="og:url" content={`${siteUrl}${address}`} />
      <link rel="canonical" href={`${siteUrl}${address}`} />
      {jsonLd && (
        <script type="application/ld+json">
          {JSON.stringify(jsonLd)}
        </script>
      )}
    </Helmet>
  )
}
