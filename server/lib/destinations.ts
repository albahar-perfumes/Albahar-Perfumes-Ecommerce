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

/** Every assigned ISO 3166-1 code. Customs refuse a made-up country of origin such as ZZ. */
export const originCodes = `AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ
  CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR
  GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP
  KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ
  NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW
  SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ
  UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW`.split(/\s+/)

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
  guestName?: string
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
/** The answer to a cancellation request was lost, so the carrier may be reviewing it. Staff record its decision or ask again. */
export const cancelUnknown = 'cancel_unknown'
/** Tracking says that the parcel is cancelled. Staff check the portal, because freeing a parcel that still moves would book a second one. */
export const cancelReported = 'cancel_reported'
/** The parcel must not leave the store or change with tracking until the cancellation is decided. */
export const isCancelling = (status: unknown) => status === cancelSending || status === cancelRequested || status === cancelUnknown || status === cancelReported

/**
 * Identifies the courier attempt staff saw, for If-Match. The event is the newest one that concerns the courier.
 * A refused or released booking adds no event, so the attempt number counts too. Abroad, so does each cancellation request and its decision.
 */
export function courierTag(order: { country?: unknown; delivery_retry_attempt?: unknown; cancel_request?: unknown; delivery_status?: unknown }, event: number) {
  const cancellation = (order.country ?? 'KW') === 'KW' ? '' : `-${order.cancel_request ?? 0}${isCancelling(order.delivery_status) ? '-open' : ''}`
  return `"${order.delivery_retry_attempt ?? 0}-${event}${cancellation}"`
}
