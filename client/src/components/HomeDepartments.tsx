import { useLingui } from '@lingui/react'
import { Link } from 'react-router-dom'
import { HomeArrow, HomeLabels } from './HomeOffer'
import './home-departments.css'

export function HomeDepartments({ locale, giftUrl }: { locale?: 'ar' | 'en'; giftUrl?: string }) {
  return <HomeLabels locale={locale}><Departments giftUrl={giftUrl} /></HomeLabels>
}

function Departments({ giftUrl }: { giftUrl?: string }) {
  const { i18n } = useLingui()
  const links = [
    ['perfume', i18n.t('Perfumes'), '/products?category_slug=perfumes'],
    ['oud', i18n.t('Oud oils'), '/products?category_slug=oud-oils'],
    ['bakhoor', i18n.t('Bakhoor'), '/products?category_slug=incense'],
    ['musk', i18n.t('Musk oils'), '/products?category_slug=musk-oils'],
    ['rose', i18n.t('Rose oils'), '/products?category_slug=flower-oils'],
    ['gifts', i18n.t('Gifts'), giftUrl ?? '/products?category_slug=perfumes'],
  ]
  return <nav aria-label={i18n.t('Departments')} className="home-departments" lang={i18n.locale} dir={i18n.locale === 'ar' ? 'rtl' : 'ltr'}>
    {links.map(([image, label, path]) => <Link key={image} to={path}>
      <img src={`/g1/nav-${image}.webp`} alt="" width="72" height="86" />
      <span>{label}</span><HomeArrow diagonal />
    </Link>)}
  </nav>
}
