export const ALBAHAR_BRAND = 'AlBahar Perfumes'
export const BRANCH_KEYS = ['fahad', 'qurain', 'bneid'] as const

export const ORDER_STATUSES = ['placed', 'confirmed', 'packed', 'dispatched', 'delivered', 'delivery_failed', 'cancelled', 'returned'] as const
export type OrderStatus = typeof ORDER_STATUSES[number]

export const STATUS_COLORS: Record<string, string> = {
  delivery_failed: 'bg-error-subtle text-ink',
  cancelled: 'bg-error-subtle text-ink',
  delivered: 'bg-success-subtle text-ink',
  placed: 'bg-surface-raised text-primary-text',
}
