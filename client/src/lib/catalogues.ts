import { i18n, type Messages } from '@lingui/core'

type Locale = 'ar' | 'en'

const shop = { ar: () => import('../i18n/ar/messages'), en: () => import('../i18n/en/messages') }
const admin = { ar: () => import('../i18n/admin/ar/messages'), en: () => import('../i18n/admin/en/messages') }

/** The languages this document has loaded. */
export const catalogues: Partial<Record<Locale, Messages>> = {}

/** Loads one language. The texts of pages/admin are in a catalogue of their own, which only the staff app downloads. */
export async function loadCatalogue(locale: Locale, staff = false) {
  if (catalogues[locale]) return
  const parts = await Promise.all([shop[locale](), staff ? admin[locale]() : undefined])
  catalogues[locale] = { ...parts[0].messages, ...parts[1]?.messages }
  i18n.load(locale, catalogues[locale])
}
