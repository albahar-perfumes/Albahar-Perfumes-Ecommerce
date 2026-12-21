import { useMemo, type ReactNode } from 'react'
import { I18nProvider, useLingui } from '@lingui/react'
import { setupI18n } from '@lingui/core'
import { messages as ar } from '../i18n/ar/messages'
import { messages as en } from '../i18n/en/messages'
import { formatKWD } from '../lib/pricing'
import type { HeroTarget } from '../../../server/lib/homepage'

// The editor can preview Arabic without changing the staff member's language.
export function HomeLabels({ locale, children }: { locale?: 'ar' | 'en'; children: ReactNode }) {
  const labels = useMemo(() => locale ? setupI18n({ locale, messages: { ar, en } }) : null, [locale])
  return labels ? <I18nProvider i18n={labels}>{children}</I18nProvider> : children
}

export function HomeArrow({ diagonal = false }: { diagonal?: boolean }) {
  return <svg aria-hidden="true" className="home-arrow" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d={diagonal ? 'M6 18 18 6M8 6h10v10' : 'M4 12h16m-6-6 6 6-6 6'} />
  </svg>
}

export function HomeChevron() {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="m5 9 7 6 7-6" />
  </svg>
}

const arabicPrice = new Intl.NumberFormat('ar-KW-u-nu-arab', { minimumFractionDigits: 3, maximumFractionDigits: 3 })

export function HomePrice({ price }: { price: number }) {
  const { i18n } = useLingui()
  return i18n.locale === 'ar'
    ? <bdi dir="rtl"><bdi>{arabicPrice.format(price)}</bdi> {i18n.t('KWD')}</bdi>
    : <bdi dir="ltr">{formatKWD(price)}</bdi>
}

export function HomeOffer({ product, locale }: { product: NonNullable<HeroTarget['product']>; locale: 'ar' | 'en' }) {
  const { i18n } = useLingui()
  const volume = product.has_variants ? null : product.volume
  const size = volume?.match(/^((?:\d+\s*[×x]\s*)?\d+(?:\.\d+)?)\s*ml$/i)
  const amount = size?.[1].split(/\s*[×x]\s*/i).map(n => Number(n).toLocaleString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en')).join(' × ')
  return <div className="home-offer">
    {volume && volume !== 'set' && <bdi>{amount ? <><bdi dir="ltr">{amount}</bdi> {i18n.t('ml')}</> : volume}</bdi>}
    <span>
      {product.list_price != null && product.list_price > product.price && <del><HomePrice price={product.list_price} /></del>}
      <HomePrice price={product.price} />
    </span>
  </div>
}
