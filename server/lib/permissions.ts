export type AccountRole = 'customer' | 'staff' | 'owner'

export const PERMISSIONS = [
  'view_orders',
  'pack_and_book_courier',
  'cancel_orders',
  'record_payments_and_refunds',
  'mark_settlements_received',
  'create_manual_orders',
  'edit_products_and_stock',
  'edit_wholesale_prices',
  'manage_sales_and_discount_codes',
  'view_partner_reports',
  'manage_pages_and_content',
  'manage_documents_and_library',
  'manage_reviews',
  'manage_staff',
  'edit_store_settings',
] as const

export type Permission = typeof PERMISSIONS[number]
