export const ALBAHAR_BRAND = 'AlBahar Perfumes'

export const ORDER_STATUSES = ['placed', 'confirmed', 'packed', 'dispatched', 'delivered', 'delivery_failed', 'cancelled', 'returned'] as const
export type OrderStatus = typeof ORDER_STATUSES[number]

export const STATUS_COLORS: Record<string, string> = {
  placed: 'bg-yellow-100 text-yellow-800',
  confirmed: 'bg-blue-100 text-blue-800',
  packed: 'bg-indigo-100 text-indigo-800',
  dispatched: 'bg-purple-100 text-purple-800',
  delivery_failed: 'bg-error-subtle text-destructive',
  returned: 'bg-surface text-ink-muted',
  delivered: 'bg-green-100 text-green-800',
  cancelled: 'bg-red-100 text-red-800',
}
