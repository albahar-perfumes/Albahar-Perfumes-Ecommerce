import { i18n } from '@lingui/core'
import type { Permission } from './types'

/** The permissions that change an order, with the names the owner sees on the Staff screen. */
export function orderPermissionLabel(permission: Permission) {
  switch (permission) {
    case 'pack_and_book_courier': return i18n.t('Pack orders and book couriers')
    case 'cancel_orders': return i18n.t('Cancel orders')
    case 'record_payments_and_refunds': return i18n.t('Record payments and refunds')
    case 'mark_settlements_received': return i18n.t('Mark settlements received')
    default: return permission
  }
}
