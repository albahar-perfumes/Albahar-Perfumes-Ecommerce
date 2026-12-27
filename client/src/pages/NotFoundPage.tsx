import { Seo } from '../components/Seo'
import { ButtonLink, SplitPage } from '../components/shop/ShopPage'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

export function NotFoundPage() {
  useLingui()
  return (
    <SplitPage title={i18n.t('Page Not Found')} intro={i18n.t('The link may have changed or the page may have been removed.')}>
      <Seo title={i18n.t('Not Found')} description={i18n.t('Page not found — {brand}', { brand: ALBAHAR_BRAND })} />
      <div className="shop-actions">
        <ButtonLink to="/">{i18n.t('Go Home')}</ButtonLink>
        <ButtonLink to="/products" variant="secondary">{i18n.t('Browse Products')}</ButtonLink>
      </div>
    </SplitPage>
  )
}
