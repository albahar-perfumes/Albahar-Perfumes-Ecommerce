import type { AdminCustomer } from '../../lib/types'

export function customerName({ name_ar, name_en, email }: AdminCustomer, locale: string) {
  return (locale === 'ar' ? name_ar || name_en : name_en || name_ar) || email
}

/** Kuwait numbers are shown the way customers say them, without the country code. */
export function customerPhone(phone: string) {
  return phone.replace(/^\+965(\d{4})(\d{4})$/, '$1 $2')
}
