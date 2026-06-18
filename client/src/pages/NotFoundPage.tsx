import { Link } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { Seo } from '../components/Seo'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

export function NotFoundPage() {
  useLingui()
  return (
    <div className="max-w-md mx-auto px-4 py-24 text-center">
      <Seo title={i18n.t('Not Found')} description={i18n.t('Page not found — {brand}', { brand: ALBAHAR_BRAND })} />
      <Helmet><meta name="robots" content="noindex" /></Helmet>
      <div className="text-7xl font-bold text-ink-dim mb-4">404</div>
      <h1 className="text-2xl font-bold mb-2">{i18n.t('Page Not Found')}</h1>
      <p className="text-ink-dim mb-8">{i18n.t('The page you\'re looking for doesn\'t exist.')}</p>
      <Link to="/" className="bg-primary text-white px-8 py-3 rounded-md hover:bg-primary-hover transition-all duration-200 ease-out inline-block">
        {i18n.t('Go Home')}
      </Link>
    </div>
  )
}
