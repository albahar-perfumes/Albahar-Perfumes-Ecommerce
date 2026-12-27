import { NavLink } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { AdminHeading } from './AdminHeading'

/** Sales and discount codes share one place in the navigation. */
export function OffersTabs() {
  const { i18n } = useLingui()
  return <>
    <AdminHeading title={i18n.t('Offers')} />
    <nav className="admin-switcher" aria-label={i18n.t('Offers')}>
      <NavLink to="/admin/sales">{i18n.t('Sales')}</NavLink>
      <NavLink to="/admin/coupons">{i18n.t('Discount codes')}</NavLink>
    </nav>
  </>
}
