import { createReview, HttpError } from './api'

type Draft = { rating: number; comment: string }
type Submission = { state: 'sending' | 'failed' | 'submitted' | 'duplicate' | 'pending' | 'approved' }

// Keep only attempted submissions across storefront navigation. A reload checks /reviews/mine.
const submissions = new Map<string, Submission>()
// The latest stars and comment for each shopper and product, until the server has the review.
const drafts = new Map<string, Draft>()
const listeners = new Set<() => void>()

export function subscribeReviewSubmissions(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function getReviewSubmission(key: string) {
  return submissions.get(key)
}

export function getReviewDraft(key: string) {
  return drafts.get(key)
}

export function keepReviewDraft(key: string, draft: Draft) {
  drafts.set(key, draft)
}

function publish(key: string, submission?: Submission) {
  if (submission) submissions.set(key, submission)
  else submissions.delete(key)
  listeners.forEach(listener => listener())
}

export function reconcileReview(key: string, state: 'pending' | 'approved' | null) {
  if (state) drafts.delete(key)
  const previous = submissions.get(key)
  if (!previous) return
  // Only a lookup after server confirmation can tell us moderation removed the review.
  if (state) publish(key, { state })
  else if (previous.state === 'pending' || previous.state === 'approved') publish(key)
}

export async function submitReview(key: string, productId: number, draft: Draft, headers: HeadersInit) {
  const previous = submissions.get(key)
  if (!draft.rating || (previous && previous.state !== 'failed')) return
  const sending: Submission = { state: 'sending' }
  publish(key, sending)
  let result: Submission
  try {
    await createReview({ product_id: productId, rating: draft.rating, comment: draft.comment.trim() || undefined }, headers)
    result = { state: 'submitted' }
  } catch (error) {
    result = error instanceof HttpError && error.status === 409 ? { state: 'duplicate' } : { state: 'failed' }
  }
  if (submissions.get(key) !== sending) return
  if (result.state !== 'failed') drafts.delete(key)
  publish(key, result)
}
