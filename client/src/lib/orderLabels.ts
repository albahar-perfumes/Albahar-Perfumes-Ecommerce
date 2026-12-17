import { i18n } from '@lingui/core'
import type { RefundMethod } from './types'

export function refundMethods(): Record<RefundMethod, string> {
  return { cash: i18n.t('Cash'), bank_transfer: i18n.t('Bank transfer'), original_card: i18n.t('Original card'), other: i18n.t('Other') }
}

export function deliveryLabel(status?: string) {
  switch (status) {
    case 'pending': return i18n.t('Waiting for driver')
    case 'dispatched': case 'accepted': return i18n.t('Driver coming to shop')
    case 'waiting_pack': return i18n.t('Driver at shop')
    case 'en_route': return i18n.t('Driver going to customer')
    case 'completed': return i18n.t('Delivered')
    case 'failed': return i18n.t('Not delivered')
    case 'canceled': return i18n.t('Cancelled')
    default: return status || i18n.t('Unknown')
  }
}

export function customerStatusLabel(status: string) {
  return status === 'delivery_failed' ? i18n.t('Not delivered') : statusLabel(status)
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
    case 'partial_return': return i18n.t('Partial return')
    case 'refused': return i18n.t('Refused delivery')
    case 'cash_restored': return i18n.t('Cash on delivery restored')
    case 'refund': return i18n.t('Refund')
    case 'refund_pending': return i18n.t('Refund pending')
    case 'refund_rejected': return i18n.t('uPayments rejected the refund')
    case 'refund_confirmed': return i18n.t('uPayments confirmed the refund')
    case 'paid': return i18n.t('Paid')
    case 'received': return i18n.t('Received')
    case 'pending': return i18n.t('Pending')
    case 'refunded': return i18n.t('Refunded')
    default: return s
  }
}
