import { Link } from 'react-router-dom'
import { Seo } from '../components/Seo'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

export function NotFoundPage() {
  useLingui()
  return (
    <div className="max-w-md mx-auto px-4 py-24 text-center">
      <Seo title={i18n.t('Not Found')} description={i18n.t('Page not found — {brand}', { brand: ALBAHAR_BRAND })} />
      <div className="text-7xl font-light font-display text-ink-dim mb-4">404</div>
      <h1 className="text-2xl font-semibold font-display mb-2">{i18n.t('Page Not Found')}</h1>
      <p className="text-ink-dim mb-8">{i18n.t('The page you\'re looking for doesn\'t exist.')}</p>
      <Link to="/" className="bg-[var(--color-primary-button)] text-white px-8 py-3 rounded-md hover:brightness-110 active:scale-[0.98] transition-transform duration-200 ease-out inline-block">
        {i18n.t('Go Home')}
      </Link>
      <Link to="/products" className="mt-3 mx-auto flex min-h-11 w-fit items-center underline underline-offset-4">{i18n.t('Browse products')}</Link>
    </div>
  )
}
