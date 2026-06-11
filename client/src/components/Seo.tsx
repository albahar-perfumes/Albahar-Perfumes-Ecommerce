import { Helmet } from 'react-helmet-async'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'

interface SeoProps {
  title: string
  description?: string
  image?: string
  jsonLd?: Record<string, unknown>
}

export function Seo({ title, description, image, jsonLd }: SeoProps) {
  useLingui()
  const { pathname } = useLocation()
  const brand = ALBAHAR_BRAND
  const fullTitle = `${title} — ${brand}`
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
      <meta property="og:url" content={`https://albaharperfumes.com${pathname}`} />
      <link rel="canonical" href={`https://albaharperfumes.com${pathname}`} />
      <link rel="alternate" hrefLang="ar" href={`https://albaharperfumes.com${pathname}`} />
      <link rel="alternate" hrefLang="en" href={`https://albaharperfumes.com${pathname}`} />
      <link rel="alternate" hrefLang="x-default" href={`https://albaharperfumes.com${pathname}`} />
      {jsonLd && (
        <script type="application/ld+json">
          {JSON.stringify(jsonLd)}
        </script>
      )}
    </Helmet>
  )
}
