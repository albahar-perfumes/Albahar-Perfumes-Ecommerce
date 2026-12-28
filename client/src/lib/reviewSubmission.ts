import { createReview, HttpError } from './api'

type Draft = { rating: number; comment: string }
type Submission = { state: 'sending' | 'failed'; draft: Draft } | { state: 'submitted' | 'duplicate' | 'pending' | 'approved' }

// Keep only attempted submissions across storefront navigation. A reload checks /reviews/mine.
const submissions = new Map<string, Submission>()
const listeners = new Set<() => void>()

export function subscribeReviewSubmissions(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function getReviewSubmission(key: string) {
  return submissions.get(key)
}

function publish(key: string, submission?: Submission) {
  if (submission) submissions.set(key, submission)
  else submissions.delete(key)
  listeners.forEach(listener => listener())
}

export function reconcileReview(key: string, state: 'pending' | 'approved' | null) {
  const previous = submissions.get(key)
  if (!previous) return
  // Only a lookup after server confirmation can tell us moderation removed the review.
  if (state) publish(key, { state })
  else if (previous.state === 'pending' || previous.state === 'approved') publish(key)
}

export async function submitReview(key: string, productId: number, draft: Draft, headers: HeadersInit) {
  const previous = submissions.get(key)
  if (!draft.rating || (previous && previous.state !== 'failed')) return
  const sending = { state: 'sending', draft } as const
  publish(key, sending)
  let result: Submission
  try {
    await createReview({ product_id: productId, rating: draft.rating, comment: draft.comment.trim() || undefined }, headers)
    result = { state: 'submitted' }
  } catch (error) {
    result = error instanceof HttpError && error.status === 409 ? { state: 'duplicate' } : { state: 'failed', draft }
  }
  if (submissions.get(key) === sending) publish(key, result)
}
