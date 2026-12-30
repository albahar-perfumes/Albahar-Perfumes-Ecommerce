import { useLingui } from '@lingui/react'
import { countries, type Country } from '../../../server/lib/destinations'
import { countryName, type AbroadFields } from '../lib/abroad'
import type { OpenDestination } from '../lib/api/shipping'
import { Field } from './shop/ShopPage'

/** Renders nothing while the shop only delivers in Kuwait. An empty value means Kuwait. */
export function CountrySelect({ id, label, value, destinations, disabled, onChange }: {
  id: string; label: string; value?: Country; destinations: OpenDestination[]; disabled?: boolean; onChange: (country?: Country) => void
}) {
  const { i18n } = useLingui()
  const open = destinations.map(d => d.country)
  // The country chosen in the cart shows before the list loads, and after the country closes.
  const options = value && !open.includes(value) ? [...open, value] : open
  if (!options.length) return null
  return <div className="shop-field shop-country">
    <label htmlFor={id}>{label}</label>
    <select id={id} disabled={disabled} value={value ?? ''} onChange={e => onChange(options.find(c => c === e.target.value))}>
      <option value="">{i18n.t('Kuwait')}</option>
      {options.map(country => <option key={country} value={country}>{countryName(country)}</option>)}
    </select>
  </div>
}

/** The address fields for every country outside Kuwait. The maximum lengths are the courier's. */
export function AbroadAddressFields({ prefix, country, form, invalid, readOnly, onChange }: {
  prefix: string; country: Country; form: AbroadFields; invalid?: boolean; readOnly?: boolean; onChange: (change: Partial<AbroadFields>) => void
}) {
  const { i18n } = useLingui()
  const { postalCode } = countries[country]
  const field = (name: keyof AbroadFields, maxLength: number, required = true) => ({
    id: `${prefix}-${name}`, name, maxLength, required, readOnly, value: form[name] ?? '', type: 'text',
    'aria-invalid': invalid && required && !form[name]?.trim(), onValue: (value: string) => onChange({ [name]: value }),
  })
  return <>
    <Field {...field('recipient', 50)} label={i18n.t('Full name of the recipient')} autoComplete="shipping name" />
    <Field {...field('street', 200)} label={i18n.t('Street address')} note={i18n.t('Include the building, floor and apartment numbers.')} autoComplete="shipping street-address" />
    <Field {...field('city', 50)} label={i18n.t('City')} half autoComplete="shipping address-level2" />
    <Field {...field('region', 50, false)} label={i18n.t('State or province (optional)')} half autoComplete="shipping address-level1" />
    <Field {...field('postal_code', 30, postalCode)} label={postalCode ? i18n.t('Postal code') : i18n.t('Postal code (optional)')} half dir="ltr" autoComplete="shipping postal-code" />
  </>
}
