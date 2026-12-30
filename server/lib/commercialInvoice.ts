import type { Response } from 'express'
import { getDb } from '../db/index.js'
import { countries, type ExportRecord } from './destinations.js'
import type { ForeignAddress } from './international.js'
import { invoiceLayout } from './invoiceLayout.js'
import { getSettings } from './settings.js'

const money = (amount: number) => `${amount.toFixed(3)} KWD`
const contents = { alcohol: 'Contains alcohol', oil: 'Oil based, no alcohol', solid: 'Solid' }

/** The customs document for one parcel. The customer's own invoice is separate. */
export function commercialInvoice(res: Response, id: number) {
  const order = getDb().prepare(`SELECT date(o.created_at,'+3 hours') AS date, o.total, o.shipping_fee, o.shipping_address,
    o.export_data, o.delivery_id, u.email FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=? AND o.country<>'KW'`).get(id) as {
    date: string; total: number; shipping_fee: number; shipping_address: string; export_data: string; delivery_id: string | null; email: string } | undefined
  if (!order) return void res.status(404).json({ ok: false, error: 'Order not found' })
  const to = JSON.parse(order.shipping_address) as ForeignAddress & { phone: string }
  const { lines, duties } = JSON.parse(order.export_data) as ExportRecord
  const { phone, email } = getSettings()
  const { pdf, row, rule } = invoiceLayout(id, false)

  row('Commercial invoice', `ALB-${id}`, 19)
  row('Date', order.date)
  if (order.delivery_id && order.delivery_id !== 'reserving') row('Pack N Move shipment', order.delivery_id)
  rule()
  row('Seller', '', 13)
  row('Al Bahar Perfumes')
  row('Kuwait City, Al-Qibla, Al-Mubarakiya, Block 7, Abdulla Al Salem Street, Al-Hafeez Building 96, Shop 2, Kuwait')
  row([phone, email].filter(Boolean).join('   '))
  row('Buyer', '', 13)
  row(to.recipient)
  row([to.street, to.city, to.region, to.postal_code, countries[to.country].en].filter(Boolean).join(', '))
  row([to.phone, order.email].join('   '))
  rule()
  for (const line of lines) {
    const discount = Math.round(line.unitPrice * 1000) * line.quantity - line.paidFils
    row(line.name, money(line.paidFils / 1000))
    row(`${line.quantity} × ${money(line.unitPrice)}${discount ? `   Discount ${money(discount / 1000)}` : ''}   HS ${line.hsCode}   Origin ${line.origin}   ${(line.weightG * line.quantity / 1000).toFixed(3)} kg`, '', 10)
    row([contents[line.contents], line.agarwood && 'Contains agarwood'].filter(Boolean).join('   '), '', 10)
  }
  rule()
  row('Declared value of goods', money(order.total - order.shipping_fee), 14)
  row('Shipping paid by the buyer', money(order.shipping_fee))
  row('Currency', 'KWD')
  row('Packed weight', `${(lines.reduce((sum, line) => sum + line.weightG * line.quantity, 0) / 1000).toFixed(3)} kg`)
  row('Terms', duties === 'DDP' ? 'DDP, duties paid by the seller' : 'DAP, duties paid by the buyer')
  pdf.pipe(res.attachment(`ALB-${id}-commercial-invoice.pdf`).set('Cache-Control', 'private, no-store'))
  pdf.end()
}
