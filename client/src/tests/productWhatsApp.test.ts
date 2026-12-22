import { i18n } from '@lingui/core'
import { expect, it } from 'vitest'
import { messages as ar } from '../i18n/ar/messages'
import { messages as en } from '../i18n/en/messages'
import { productWhatsAppMessage } from '../lib/productWhatsApp'

it('updates the order, displayed total and product link when the shopper changes size and quantity', () => {
  i18n.load('en', en)
  i18n.activate('en')
  const url = 'https://shop.test/products/rose'
  expect(productWhatsAppMessage({ label: 'Rose & Oud · 15 ml', price: 5, quantity: 1, url: `${url}?variant=11` }))
    .toBe('I would like to order Rose & Oud · 15 ml\nQuantity: 1\nPrice: 5.000 KWD\nhttps://shop.test/products/rose?variant=11')
  expect(productWhatsAppMessage({ label: 'Rose & Oud · 30 ml', price: 9.125, quantity: 3, url: `${url}?variant=12` }))
    .toBe('I would like to order Rose & Oud · 30 ml\nQuantity: 3\nPrice: 27.375 KWD\nhttps://shop.test/products/rose?variant=12')
})

it('uses Arabic for the selected size, quantity and availability question', () => {
  i18n.load('ar', ar)
  i18n.activate('ar')
  const url = 'https://shop.test/products/rose'
  expect(productWhatsAppMessage({ label: 'ورد · ١٥ مل', price: 5, quantity: 2, url: `${url}?variant=11` }))
    .toMatch(/^أود طلب ورد · ١٥ مل\nالكمية: [٢2]\nالسعر: 10\.000 KWD\nhttps:\/\/shop\.test\/products\/rose\?variant=11$/)
  expect(productWhatsAppMessage({ label: 'ورد · ٣٠ مل', price: 9.125, quantity: 1, url: `${url}?variant=12`, soldOut: true }))
    .toMatch(/^هل يتوفر ورد · ٣٠ مل؟\nالكمية: [١1]\nالسعر: 9\.125 KWD\nhttps:\/\/shop\.test\/products\/rose\?variant=12$/)
})
