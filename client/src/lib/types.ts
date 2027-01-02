import type { Duties } from '../../../server/lib/destinations'
import type { Permission } from '../../../server/lib/permissions'
import type { ProductDocument } from '../../../server/lib/productDocuments'

export type { Permission }

export function can(user: User | null, permission: Permission) {
  return user?.role === 'owner' || (user?.role === 'staff' && !!user.permissions?.includes(permission))
}

// Profiles cached before the owner migration still have the old label until sign-in.
export function hasAdminNavigation(role: User['role'] | 'admin') {
  return role === 'owner' || role === 'staff' || role === 'admin'
}

export interface User {
  id: number
  email: string
  name_ar: string
  name_en: string
  phone: string | null
  role: 'customer' | 'owner' | 'staff'
  permissions: Permission[]
  locale: string
  is_wholesale: number
  created_at: string
}

export type ProductText = { ar?: string; en?: string }
export interface ProductDetails {
  top?: ProductText
  heart?: ProductText
  base?: ProductText
  ingredients?: ProductText
  usage?: ProductText
  faq?: { question: ProductText; answer: ProductText }[]
  alt?: Record<string, ProductText>
}

export interface Product {
  id: number
  sku: string
  name_ar: string
  name_en: string
  description_ar: string
  description_en: string
  price: number
  list_price?: number | null
  rating_average?: number | null
  review_count?: number
  category_id: number | null
  tags: string | null
  concentration: string | null
  volume: string | null
  stock: number
  /** Derived (variant stock when variants exist) — admin list only. */
  effective_stock?: number
  has_variants?: boolean
  /** Admin list only. */
  sizes?: AdminVariant[]
  single_variant?: Pick<Variant, 'id' | 'name_ar' | 'name_en'>
  images: string | null
  details?: ProductDetails
  details_version?: number
  slug: string
  featured: number
  origin: string | null
  meta_title_ar: string | null
  meta_title_en: string | null
  meta_description_ar: string | null
  meta_description_en: string | null
  wholesale_price?: number | null
  in_stock?: boolean
  /** Product detail only, when there are no separate sizes. */
  available_quantity?: number
  /** Product detail only. */
  documents?: ProductDocument[]
  /** Product page only. */
  related?: Product[]
  /** Product page only, the newest 20. */
  reviews?: Review[]
}

export interface Category {
  id: number
  name_ar: string
  name_en: string
  slug: string
  parent_id: number | null
}

export interface Variant {
  list_price?: number | null
  id: number
  product_id: number
  name_ar: string
  name_en: string
  price: number | null
  /** Public since the size-availability sync: lets the PDP grey out sold-out sizes. */
  stock: number
  sku: string
}

export interface CartItem {
  product: Product
  variant: Variant | null
  quantity: number
  revision?: string
}

export interface OrderItem {
  id: number
  order_id: number
  product_id: number
  variant_id: number | null
  quantity: number
  unit_price: number
  product_name_ar: string
  product_name_en: string
  product_images?: string | null
  variant_name_ar: string | null
  variant_name_en: string | null
}

export interface Order {
  id: number
  user_id: number
  status: string
  total: number
  discount: number
  shipping_fee: number
  address_id: number | null
  shipping_address: string | null
  notes: string | null
  payment_status: 'paid' | 'pending' | 'refunded'
  payment_method: 'online' | 'cash_on_delivery'
  created_at: string
  items: OrderItem[]
  delivery_id?: string
  delivery_status?: string
  delivery_tracking_url?: string
}

export interface Address {
  id: number
  user_id: number
  label: string | null
  street: string
  city: string
  area: string | null
  block: string | null
  building: string | null
  floor: string | null
  apartment: string | null
  latitude: number | null
  longitude: number | null
  is_default: number
  /** KW in Kuwait. Only addresses abroad use the next three fields. */
  country?: string
  recipient?: string | null
  region?: string | null
  postal_code?: string | null
}

export interface Review {
  id: number
  product_id: number
  rating: number
  comment: string | null
  created_at: string
  /** First name and last initial. Null when the account name is not clear enough to shorten. */
  name: { ar: string | null; en: string | null }
}

export type Partner = { id: number; name: string; phone: string; notes: string; active: number }

export interface Coupon {
  partner_id: number | null
  starts_at: string | null
  per_customer_limit: number | null
  applies_to_sale_items: number
  id: number
  code: string
  type: 'percentage' | 'fixed'
  value: number
  min_order: number
  usage_limit: number | null
  used_count: number
  expires_at: string | null
  active: number
  created_at: string
}

type OrderSum = { orders: number; total: number }
export interface AdminStats {
  online: OrderSum
  cash: OrderSum
  /** The part of these sales that ships outside Kuwait. */
  international: OrderSum
  settlements: OrderSum
  lowSizes: number
}

export type RefundMethod = 'cash' | 'bank_transfer' | 'original_card' | 'other'
export type ReturnedItem = { item_id: number; quantity: number }

/** The next job staff have for an order. Finished orders have none. */
export type OrderQueue = 'pack' | 'failed' | 'refund' | 'courier' | 'settlement' | 'placed'

export type CustomsStatus = 'waiting' | 'held' | 'cleared'
export interface AdminOrder extends Order {
  /** KW, or the country that Pack N Move ships this order to. Only orders abroad use the next five fields. */
  country?: string
  duties?: Duties | null
  customs_status?: CustomsStatus | null
  /** Counts the cancellation requests, so a decision applies only to the request staff saw. */
  cancel_request?: number
  delivery_label_url?: string | null
  /** Why the courier that Pack N Move uses refused the parcel, in its own words. */
  delivery_error?: string | null
  /** The latest tracking event in the carrier's own words. */
  delivery_event?: { title: string; notes: string; location: string; at: string } | null
  queue: OrderQueue | null
  utm_source: string | null
  utm_medium: string | null
  utm_campaign: string | null
  partner_name: string | null
  discount_code: string | null
  settlement_status: 'pending' | 'received' | null
  settlement_received_on: string | null
  cash_blocked: boolean
  payment_review_required: boolean
  refundable_fils: number | null
  history: Array<{
    id: number
    actor: 'staff' | 'armada' | 'pack_n_move' | 'gateway' | 'customer' | 'system'
    field: 'fulfilment' | 'payment' | 'settlement' | 'invoice'
    old_value: string | null
    new_value: string
    name_ar: string | null
    name_en: string | null
    created_at: string
    note: string | null
    items: (ReturnedItem & { stock_held: number })[]
    amount: number | null
    method: RefundMethod | null
    needs_reference: number | null
  }>
  user_name_ar: string
  user_name_en: string
  user_email: string
  user_phone: string | null
  /** The phone number with its country code, or null when it cannot be called. */
  contact_phone: string | null
  upi_status?: string
  delivery_branch?: string
  booking_reference?: string | null
  delivery_retry_attempt?: number
  delivery_fee?: number
}

export interface AdminCustomer {
  id: number
  email: string
  name_ar: string | null
  name_en: string | null
  phone: string | null
  is_wholesale: number
  order_count: number
}
export type CustomerOrder = Pick<Order, 'id' | 'created_at' | 'status' | 'payment_method' | 'payment_status' | 'total'>

export interface AdminReview extends Omit<Review, 'name'> {
  approved: 0 | 1
  product_name_ar: string
  product_name_en: string
  user_name_ar: string
  user_name_en: string
}

export interface AdminVariant extends Variant {
  wholesale_price?: number | null
  stock: number
}

export interface InstagramPost {
  id: number
  post_url: string
  thumbnail_url: string | null
  caption: string | null
  permalink: string
  display_order: number
  created_at: string
}

export interface BlogPost {
  id: number
  title_ar: string
  title_en: string
  slug: string
  excerpt_ar: string | null
  excerpt_en: string | null
  body_ar: string
  body_en: string
  image_url: string | null
  meta_title_ar: string | null
  meta_title_en: string | null
  meta_description_ar: string | null
  meta_description_en: string | null
  published: number
  created_at: string
  updated_at: string
}

export interface ApiResponse<T> {
  ok: boolean
  total?: number
  page?: number
  limit?: number
  data?: T
  error?: string
}
