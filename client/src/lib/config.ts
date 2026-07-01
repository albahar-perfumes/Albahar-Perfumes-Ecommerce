export const ALBAHAR_BRAND = 'AlBahar Perfumes'

export const WHATSAPP_NUMBER = import.meta.env.VITE_WHATSAPP_NUMBER || '96597266637'
export const TIKTOK_URL = 'https://www.tiktok.com/@albaharcompany'
export const INSTAGRAM_URL = 'https://www.instagram.com/albaharperfumes/'
export const FACEBOOK_URL = 'https://www.facebook.com/AlBaharPerfumes78/'
export const SNAPCHAT_URL = 'https://www.snapchat.com/@albaharscent'

export const DELIVERY_FEE = (() => { const parsed = Number(import.meta.env.VITE_DELIVERY_FEE); return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0 })()

export const ORDER_STATUSES = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'] as const
export type OrderStatus = typeof ORDER_STATUSES[number]

export const STATUS_COLORS: Record<string, string> = {
  pending: 'bg-yellow-100 text-yellow-800',
  confirmed: 'bg-blue-100 text-blue-800',
  processing: 'bg-indigo-100 text-indigo-800',
  shipped: 'bg-purple-100 text-purple-800',
  delivered: 'bg-green-100 text-green-800',
  cancelled: 'bg-red-100 text-red-800',
}
