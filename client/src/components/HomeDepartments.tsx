import { useLingui } from '@lingui/react'
import { Link } from 'react-router-dom'
import { HomeArrow, HomeLabels } from './HomeOffer'
import './home-departments.css'

type GiftLink = { giftUrl?: string; giftLoading?: boolean }

export function HomeDepartments({ locale, ...gift }: GiftLink & { locale?: 'ar' | 'en' }) {
  return <HomeLabels locale={locale}><Departments {...gift} /></HomeLabels>
}

function Departments({ giftUrl, giftLoading }: GiftLink) {
  const { i18n } = useLingui()
  const links: [string, string, string | undefined][] = [
    ['perfume', i18n.t('Perfumes'), '/products?category_slug=perfumes'],
    ['oud', i18n.t('Oud oils'), '/products?category_slug=oud-oils'],
    ['bakhoor', i18n.t('Bakhoor'), '/products?category_slug=incense'],
    ['musk', i18n.t('Musk oils'), '/products?category_slug=musk-oils'],
    ['rose', i18n.t('Rose oils'), '/products?category_slug=flower-oils'],
    ['gifts', i18n.t('Gifts'), giftUrl],
  ]
  return <nav aria-label={i18n.t('Departments')} className="home-departments" lang={i18n.locale} dir={i18n.locale === 'ar' ? 'rtl' : 'ltr'}>
    {links.map(([image, label, path]) => {
      const content = <><img src={`/g1/nav-${image}.webp`} alt="" width="72" height="86" /><span>{label}</span></>
      return path ? <Link key={image} to={path}>{content}<HomeArrow diagonal /></Link>
        : <span key={image}>{content}{giftLoading && <span aria-hidden="true" className="home-arrow" />}</span>
    })}
  </nav>
}
