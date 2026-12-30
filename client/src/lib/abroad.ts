import { i18n } from '@lingui/core'
import { countries, isCountry, type Country, type Duties } from '../../../server/lib/destinations'

/** The country of an address outside Kuwait. Addresses saved before international shipping have no country. */
export const countryAbroad = (address?: { country?: string | null } | null) => isCountry(address?.country) ? address.country : undefined

export function countryName(country: Country) {
  return countries[country][i18n.locale === 'ar' ? 'ar' : 'en']
}

export function dutiesNote(duties: Duties, country: Country) {
  return duties === 'DDP' ? i18n.t('The price includes import duties and taxes.')
    : i18n.t('Import duties and taxes are not included. You pay them before you receive your parcel in {country}.', { country: countryName(country) })
}

export const closedNote = (country: Country) => i18n.t('We do not deliver to {country} at the moment.', { country: countryName(country) })

export const tooHeavyNote = (country: Country) => i18n.t('This order is too heavy to ship to {country}. Reduce the quantities or place separate orders.', { country: countryName(country) })

/** A guide for the shopper. The shop always charges in KWD. */
export function approximate(kwd: number, currency: string, rate: number) {
  return new Intl.NumberFormat(i18n.locale === 'ar' ? 'ar-KW-u-nu-latn' : 'en', { style: 'currency', currency }).format(kwd * rate)
}

export type AbroadFields = { recipient?: string; street: string; city: string; region?: string; postal_code?: string }
/** The first required field that is still empty. */
export function missingAbroad(country: Country, form: AbroadFields) {
  const required = ['recipient', 'street', 'city', ...(countries[country].postalCode ? ['postal_code'] as const : [])] as const
  return required.find(name => !form[name]?.trim())
}
