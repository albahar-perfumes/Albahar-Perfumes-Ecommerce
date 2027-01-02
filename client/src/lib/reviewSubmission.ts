import { createReview, HttpError } from './api'
import type { Product } from './types'

type Draft = { rating: number; comment: string }
type Review = {
  product: Pick<Product, 'sku' | 'name_en' | 'name_ar'>
  draft?: Draft
  submission?: 'sending' | 'failed' | 'submitted' | 'duplicate' | 'changed' | 'pending' | 'approved'
}

// One draft and its submission per shopper and product. A reload checks /reviews/mine.
const reviews = new Map<string, Review>()
const listeners = new Set<() => void>()

export function subscribeReviewSubmissions(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function getReview(key: string, product: Product) {
  const review = reviews.get(key)
  const original = review?.product
  // The catalogue allows a name or SKU correction. Only a change to all three replaces the product.
  if (original && original.sku !== product.sku && original.name_en !== product.name_en && original.name_ar !== product.name_ar) return
  return review
}

export function keepReviewDraft(key: string, product: Product, draft: Draft) {
  const { sku, name_en, name_ar } = product
  const review = getReview(key, product) ?? { product: { sku, name_en, name_ar } }
  publish(key, { ...review, draft })
}

function publish(key: string, review?: Review) {
  if (review) reviews.set(key, review)
  else reviews.delete(key)
  listeners.forEach(listener => listener())
}

export function reconcileReview(key: string, state: 'pending' | 'approved' | null) {
  const previous = reviews.get(key)
  if (!previous) return
  // Only a lookup after server confirmation can tell us moderation removed the review.
  if (state) publish(key, { product: previous.product, submission: state })
  else if (previous.submission === 'pending' || previous.submission === 'approved') publish(key)
}

export async function submitReview(key: string, product: Product, headers: HeadersInit) {
  const review = getReview(key, product)
  if (!review?.draft?.rating || (review.submission && review.submission !== 'failed')) return
  const { draft, product: expected_product } = review
  const sending: Review = { ...review, submission: 'sending' }
  publish(key, sending)
  let submission: Review['submission']
  try {
    await createReview({ product_id: product.id, rating: draft.rating, comment: draft.comment.trim() || undefined, expected_product }, headers)
    submission = 'submitted'
  } catch (error) {
    submission = error instanceof HttpError && error.status === 409
      ? error.message === 'REVIEW_PRODUCT_CHANGED' ? 'changed' : 'duplicate'
      : 'failed'
  }
  if (reviews.get(key) !== sending) return
  publish(key, { product: expected_product, submission, draft: submission === 'failed' ? draft : undefined })
}
