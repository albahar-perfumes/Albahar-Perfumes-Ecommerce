import { i18n } from '@lingui/core'

export function deliveryLabel(status?: string) {
  switch (status) {
    case 'pending': case 'dispatched': return i18n.t('Waiting for driver')
    case 'accepted': return i18n.t('Driver coming to shop')
    case 'waiting_pack': return i18n.t('Driver at shop')
    case 'en_route': return i18n.t('Driver going to customer')
    case 'completed': return i18n.t('Delivered')
    case 'failed': return i18n.t('Not delivered')
    case 'canceled': return i18n.t('Cancelled')
    default: return status || i18n.t('Unknown')
  }
}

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
