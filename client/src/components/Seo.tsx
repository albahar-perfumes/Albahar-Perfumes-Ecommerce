import { Helmet } from 'react-helmet-async'
import { useLocation } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'

interface SeoProps {
  title: string
  description?: string
}

export function Seo({ title, description }: SeoProps) {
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
      <link rel="canonical" href={`${import.meta.env.VITE_SITE_URL || 'https://albaharperfumes.com'}${pathname}`} />
    </Helmet>
  )
}
