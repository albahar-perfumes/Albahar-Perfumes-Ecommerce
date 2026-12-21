import { useMemo, type ReactNode } from 'react'
import { I18nProvider, useLingui } from '@lingui/react'
import { setupI18n } from '@lingui/core'
import { messages as ar } from '../i18n/ar/messages'
import { messages as en } from '../i18n/en/messages'
import { displayPrices } from '../lib/pricing'
import type { Product } from '../lib/types'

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

export function HomeOffer({ product, locale }: { product: Product; locale: 'ar' | 'en' }) {
  const { i18n } = useLingui()
  const { current, original } = displayPrices(product)
  const volume = product.has_variants ? null : product.volume
  const size = volume?.match(/^(\d+(?:\.\d+)?)\s*ml$/i)
  const amount = size ? Number(size[1]).toLocaleString(locale === 'ar' ? 'ar-KW' : 'en') : null
  return <div className="home-offer">
    {volume && volume !== 'set' && <bdi>{amount ? <>{amount} {i18n.t('ml')}</> : volume}</bdi>}
    <span>{original && <del dir="ltr">{original}</del>}<bdi dir="ltr">{current}</bdi></span>
  </div>
}
