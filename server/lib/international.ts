import { z } from 'zod'
import type { getDb } from '../db/index.js'
import { countries, countryCodes, isCountry, originCodes, type AdminDestination, type Country, type Destination, type ExportQuote, type ExportRecord, type ProductShipping } from './destinations.js'
import { packNMoveReady } from './packNMove.js'
import type { Line } from './pricing.js'
import { phoneDigits, validPhone } from './refusals.js'
import { finished } from './settingTexts.js'

const fils = z.number().min(0).max(999999).multipleOf(0.001)
const country = z.enum(countryCodes)
const text = z.string().trim().max(240)
export const destinationInput = z.object({
  enabled: z.boolean(),
  estimate: z.object({ ar: text, en: text }).strict(),
  duties: z.enum(['DAP', 'DDP']),
  freeOver: fils.nullable(),
  rates: z.array(z.object({ upToKg: z.number().positive().max(100), fee: fils.positive() }).strict()).max(30)
    .refine(rates => rates.every((rate, i) => !i || rate.upToKg > rates[i - 1].upToKg)),
  allowAlcohol: z.boolean(), allowAgarwood: z.boolean(),
  exchangeRate: z.number().positive().max(10000).nullable(),
}).strict() satisfies z.ZodType<Destination>

const cm = z.number().positive().max(200)
const parcel = z.object({ weightG: z.number().int().positive().max(100_000), lengthCm: cm, widthCm: cm, heightCm: cm }).strict()
export const productShippingInput = z.object({
  hsCode: z.string().regex(/^(\d{6,12})?$/), origin: z.string().refine(code => !code || originCodes.includes(code)),
  contents: z.enum(['alcohol', 'oil', 'solid']).nullable(), agarwood: z.boolean().nullable(),
  countries: z.array(country).transform(list => [...new Set(list)]),
  parcels: z.record(z.string().regex(/^\d+$/), parcel),
}).strict() satisfies z.ZodType<ProductShipping>

const line = (max: number) => z.string().trim().min(1).max(max)
const optional = (max: number) => z.string().trim().max(max).nullish().transform(value => value || null)
/** An address abroad. The limits are the carrier's own. */
export const foreignAddress = z.object({
  country, recipient: line(50), street: line(200), city: line(50),
  region: optional(50), postal_code: optional(30), label: optional(100),
}).refine(address => address.postal_code || !countries[address.country].postalCode, { path: ['postal_code'] })
export type ForeignAddress = z.infer<typeof foreignAddress>

/** Eight digits are a full number in Qatar, Bahrain and Oman too, so a number abroad needs its country code. The carrier accepts 15 characters. */
export function internationalPhone(value: unknown) {
  const phone = `+${phoneDigits(value).replace(/^00/, '')}`
  return /^\s*(\+|00|٠٠|۰۰)[\d٠-٩۰-۹\s().-]+$/.test(String(value ?? '')) && validPhone(phone) && phone.length <= 15 ? phone : null
}

type Db = ReturnType<typeof getDb>
export function addForeignAddress(db: Db, userId: number, a: ForeignAddress, isDefault = false) {
  return Number(db.prepare(`INSERT INTO addresses (user_id, label, street, city, country, recipient, region, postal_code, is_default)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(userId, a.label, a.street, a.city, a.country, a.recipient, a.region, a.postal_code, Number(isDefault)).lastInsertRowid)
}

export function readDestinations(db: Db): AdminDestination[] {
  const rows = db.prepare('SELECT country, data, revision FROM destinations').all() as { country: string; data: string; revision: number }[]
  return countryCodes.flatMap(code => {
    const row = rows.find(row => row.country === code)
    return row ? [{ ...destinationInput.parse(JSON.parse(row.data)), country: code, revision: row.revision }] : []
  })
}

/** The countries shoppers can choose now. Without the carrier's credentials there are none. */
export const openDestinations = (db: Db) => packNMoveReady() ? readDestinations(db).filter(d => d.enabled) : []

export function destinationProblem(input: Destination, db: Db) {
  if (!input.enabled) return null
  if (!input.rates.length) return 'RATES_REQUIRED'
  if (!finished(input.estimate.ar) || !finished(input.estimate.en)) return 'ESTIMATE_REQUIRED'
  if (!input.exchangeRate) return 'EXCHANGE_RATE_REQUIRED'
  if (!db.prepare("SELECT 1 FROM pages WHERE slug='policy:international' AND published IS NOT NULL").get()) return 'POLICY_REQUIRED'
  return null
}

export function readProductShipping(db: Db, id: number) {
  const row = db.prepare('SELECT data, revision FROM product_shipping WHERE product_id=?').get(id) as { data: string; revision: number } | undefined
  return row && { shipping: productShippingInput.parse(JSON.parse(row.data)), revision: row.revision }
}

/** Prices a parcel and finds what cannot be sent. Anything staff have not classified counts as blocked. */
export function quoteExport(db: Db, code: unknown, items: Line[]) {
  const destination = isCountry(code) && openDestinations(db).find(d => d.country === code)
  if (!destination) return null
  const name = db.prepare('SELECT name_en FROM products WHERE id=?').pluck()
  const blocked: ExportQuote['blocked'] = []
  const lines: Omit<ExportRecord['lines'][number], 'unitPrice' | 'paidFils'>[] = []
  let actual = 0, volumetric = 0
  for (const item of items) {
    const { product_id, quantity } = item, variant_id = item.variant_id ?? null
    const saved = readProductShipping(db, product_id)?.shipping
    const packed = saved?.parcels[variant_id ?? 0]
    if (!saved || !packed || !saved.hsCode || !saved.origin || saved.contents === null || saved.agarwood === null ||
        !saved.countries.includes(destination.country) || (saved.contents === 'alcohol' && !destination.allowAlcohol) ||
        (saved.agarwood && !destination.allowAgarwood)) {
      blocked.push({ product_id, variant_id })
      continue
    }
    actual += packed.weightG * quantity
    volumetric += packed.lengthCm * packed.widthCm * packed.heightCm / 5 * quantity
    lines.push({ ...packed, product_id, variant_id, name: String(name.get(product_id)), quantity,
      hsCode: saved.hsCode, origin: saved.origin, contents: saved.contents, agarwood: saved.agarwood })
  }
  // Couriers charge for size when a light parcel is large: cm³ / 5000 is its weight in kg. They compare whole parcels, not items.
  const grams = Math.max(actual, volumetric)
  // The margin is for floating point, where 1.005 kg is 1004.9999999999999 g.
  const rate = destination.rates.find(rate => grams <= rate.upToKg * 1000 + 0.001)
  const { country, freeOver, duties, estimate, exchangeRate } = destination
  const quote: ExportQuote = {
    country, blocked, tooHeavy: !blocked.length && !rate, fee: blocked.length ? null : rate?.fee ?? null,
    freeOver, duties, estimate, currency: countries[country as Country].currency, exchangeRate,
  }
  return { quote, lines }
}
