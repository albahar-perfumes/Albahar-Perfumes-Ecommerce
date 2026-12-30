import type { Bilingual } from './homepage.js'

/** The countries staff can turn on. The client shares this file, so it must not import server code. */
export const countries = {
  SA: { ar: 'السعودية', en: 'Saudi Arabia', dial: '+966', currency: 'SAR', postalCode: true },
  AE: { ar: 'الإمارات', en: 'United Arab Emirates', dial: '+971', currency: 'AED', postalCode: false },
  QA: { ar: 'قطر', en: 'Qatar', dial: '+974', currency: 'QAR', postalCode: false },
  BH: { ar: 'البحرين', en: 'Bahrain', dial: '+973', currency: 'BHD', postalCode: true },
  OM: { ar: 'عُمان', en: 'Oman', dial: '+968', currency: 'OMR', postalCode: true },
} as const
export type Country = keyof typeof countries
export const countryCodes = Object.keys(countries) as Country[]
export const isCountry = (value: unknown): value is Country => typeof value === 'string' && Object.hasOwn(countries, value)

/** DAP: the customer pays import duties on delivery. DDP: the price already includes them. */
export type Duties = 'DAP' | 'DDP'

export type Destination = {
  enabled: boolean
  estimate: Bilingual
  duties: Duties
  /** Goods total in KWD that makes delivery free, or null. The Kuwait threshold never applies abroad. */
  freeOver: number | null
  /** Fee in KWD for a parcel up to each weight, lightest first. A heavier parcel cannot be ordered. */
  rates: { upToKg: number; fee: number }[]
  /** Written clearance from the carrier and the destination for these contents. */
  allowAlcohol: boolean
  allowAgarwood: boolean
  /** How much of the local currency one KWD buys. It only sets the approximate total shown to shoppers. */
  exchangeRate: number | null
}
export type AdminDestination = Destination & { country: Country; revision: number }

export type Contents = 'alcohol' | 'oil' | 'solid'
export type Parcel = { weightG: number; lengthCm: number; widthCm: number; heightCm: number }
export type ProductShipping = {
  hsCode: string
  /** Two-letter code of the country that made the product. */
  origin: string
  contents: Contents | null
  agarwood: boolean | null
  countries: Country[]
  /** One packed unit of each size, by size ID. A product without sizes uses "0". */
  parcels: Record<string, Parcel>
}

export type ExportBlock = { product_id: number; variant_id: number | null }
export type ExportQuote = {
  country: Country
  /** Products that cannot go to this country. The order cannot be placed while one is left. */
  blocked: ExportBlock[]
  tooHeavy: boolean
  fee: number | null
  freeOver: number | null
  duties: Duties
  estimate: Bilingual
  currency: string
  exchangeRate: number | null
}

/** What the order keeps, so later catalogue or rate changes never alter its customs documents. */
export type ExportRecord = {
  duties: Duties
  estimate: Bilingual
  lines: (Parcel & {
    product_id: number; variant_id: number | null; name: string; quantity: number; unitPrice: number
    /** What the customer paid for the whole line, in fils, after the discount. */
    paidFils: number
    hsCode: string; origin: string; contents: Contents; agarwood: boolean
  })[]
}

/** The carrier has not answered the cancellation request yet, so there is no decision to record. */
export const cancelSending = 'cancel_sending'
/** The carrier reviews the cancellation. Staff record its decision. */
export const cancelRequested = 'cancel_requested'
export const isCancelling = (status: unknown) => status === cancelSending || status === cancelRequested
