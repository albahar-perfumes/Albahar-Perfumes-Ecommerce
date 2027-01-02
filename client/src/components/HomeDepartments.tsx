import { useContext } from 'react'
import { useLingui } from '@lingui/react'
import { Link } from 'react-router-dom'
import { HomeArrow, HomeLabels } from './HomeOffer'
import { GiftContext, photos } from './useShopDepartments'
import './home-departments.css'

export function HomeDepartments({ locale }: { locale?: 'ar' | 'en' }) {
  return <HomeLabels locale={locale}><Departments /></HomeLabels>
}

function Departments() {
  const { i18n } = useLingui()
  const { departments, discovery } = useContext(GiftContext)
  const links = [
    ['perfumes', i18n.t('Perfumes')],
    ['oud-oils', i18n.t('Oud oils')],
    ['incense', i18n.t('Bakhoor')],
    ['musk-oils', i18n.t('Musk oils')],
    ['flower-oils', i18n.t('Rose oils')],
    ['gifts', i18n.t('Gifts')],
  ]
  return <nav aria-label={i18n.t('Departments')} className="home-departments" lang={i18n.locale} dir={i18n.locale === 'ar' ? 'rtl' : 'ltr'}>
    {links.map(([slug, label]) => {
      const path = departments.find(item => item.slug === slug)?.to
      const content = <><img src={`/g1/nav-${photos.get(slug)}.webp`} alt="" width="72" height="86" /><span>{label}</span></>
      return path ? <Link key={slug} to={path}>{content}<HomeArrow diagonal /></Link>
        : <span key={slug}>{content}{slug === 'gifts' && discovery === undefined && <span aria-hidden="true" className="home-arrow" />}</span>
    })}
  </nav>
}
