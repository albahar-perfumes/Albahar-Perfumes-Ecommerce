import { i18n } from '@lingui/core'

export function statusLabel(s: string): string {
  switch (s) {
    case 'all': return i18n.t('All')
    case 'placed': return i18n.t('Placed')
    case 'confirmed': return i18n.t('Confirmed')
    case 'packed': return i18n.t('Packed')
    case 'dispatched': return i18n.t('Dispatched')
    case 'delivered': return i18n.t('Delivered')
    case 'delivery_failed': return i18n.t('Delivery failed')
    case 'cancelled': return i18n.t('Cancelled')
    case 'returned': return i18n.t('Returned')
    case 'paid': return i18n.t('Paid')
    case 'pending': return i18n.t('Pending')
    case 'refunded': return i18n.t('Refunded')
    default: return s
  }
}
