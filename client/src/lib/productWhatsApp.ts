import { i18n } from '@lingui/core'
import { displayPrices } from './pricing'

interface ProductSelection {
  label: string
  price: number
  quantity: number
  url: string
  soldOut?: boolean
}

export function productWhatsAppMessage({ label, price, quantity, url, soldOut }: ProductSelection) {
  const order = soldOut ? i18n.t('Is {label} available?', { label }) : i18n.t('I would like to order {label}', { label })
  const details = i18n.t('Quantity: {quantity}\nPrice: {price}', {
    quantity: quantity.toLocaleString(i18n.locale), price: displayPrices({ price }, quantity).current,
  })
  return `${order}\n${details}\n${url}`
}
