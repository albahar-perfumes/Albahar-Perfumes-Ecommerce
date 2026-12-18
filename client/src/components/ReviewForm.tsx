import { useRef, useState } from 'react'
import { i18n } from '@lingui/core'
import { useAuth } from '../contexts/AuthContext'
import { createReview, HttpError } from '../lib/api'
import { useReviewSubmission } from '../contexts/ReviewSubmissions'
import { Button } from './Button'
import { Textarea } from './Input'

interface ReviewFormProps {
  productId: number
  productName: string
  hasReviewed: boolean
}

function Stars({ rating, interactive, onChange, size = 'md' }: {
  rating: number
  interactive?: boolean
  onChange?: (r: number) => void
  size?: 'sm' | 'md' | 'lg'
}) {
  const [hover, setHover] = useState(0)
  const s = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-8 h-8' : 'w-6 h-6'

  return (
    <div className="flex min-w-0 max-w-full gap-0.5" dir="ltr">
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= (hover || rating)
        return (
          <button
            key={star}
            type={interactive ? 'button' : undefined}
            disabled={!interactive}
            className={`${s} min-w-0 ${interactive ? 'cursor-pointer hover:scale-110 transition-transform' : 'cursor-default'}`}
            onMouseEnter={() => interactive && setHover(star)}
            onMouseLeave={() => interactive && setHover(0)}
            onClick={(e) => { e.stopPropagation(); if (interactive && onChange) onChange(star) }}
            aria-label={i18n.t('{count} out of 5 stars', { count: star })}
            tabIndex={interactive ? 0 : -1}
          >
            <svg viewBox="0 0 24 24" fill={filled ? '#f59e0b' : 'none'} stroke={filled ? '#f59e0b' : '#d1d5db'} strokeWidth="1.5" className="w-full h-full">
              <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
            </svg>
          </button>
        )
      })}
    </div>
  )
}

export function ReviewForm({ productId, productName, hasReviewed }: ReviewFormProps) {
  const { user } = useAuth()
  const { submission, setSubmission } = useReviewSubmission(productId, user?.id)
  const draft = submission && 'draft' in submission ? submission.draft : undefined
  const [rating, setRating] = useState(draft?.rating ?? 0)
  const [comment, setComment] = useState(draft?.comment ?? '')
  const [submitted, setSubmitted] = useState(false)
  const pending = submission?.status === 'pending'
  const focusOutcome = useRef(false)

  if (!user) {
    return (
      <div className="bg-surface rounded-lg p-4 sm:p-6 text-center">
        <p className="text-sm text-ink-dim">{i18n.t('Please log in to leave a review')}</p>
      </div>
    )
  }

  if (!pending && (hasReviewed || submission?.status === 'saved' || submission?.status === 'duplicate')) {
    return (
      <div key="outcome" role="status" tabIndex={-1} ref={node => {
        if (node && focusOutcome.current) {
          node.focus({ preventScroll: true })
          focusOutcome.current = false
        }
      }} className={`bg-surface rounded-lg p-4 sm:p-6 text-center ${submitted ? 'animate-fade-in' : ''}`}>
        {submitted ? <>
          <div className="text-3xl mb-2">&#10003;</div>
          <p className="text-sm font-medium text-ink">{i18n.t('Review submitted successfully')}</p>
        </> : <p className="text-sm text-ink-dim">{i18n.t('You already reviewed this product')}</p>}
      </div>
    )
  }

  const handleSubmit = async () => {
    const draft = { rating, comment }
    setSubmission({ status: 'pending', draft })
    try {
      const body: { product_id: number; rating: number; comment?: string } = { product_id: productId, rating }
      if (comment.trim()) body.comment = comment.trim()
      const review = await createReview(body)
      setSubmitted(true)
      setSubmission({ status: 'saved', review })
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : ''
      if (e instanceof HttpError && e.status === 409) {
        setSubmission({ status: 'duplicate' })
      } else {
        setSubmission({ status: 'failed', draft, error: msg || i18n.t('Failed to submit review') })
      }
    }
  }

  return (
    <div className="bg-surface rounded-lg p-4 sm:p-6" ref={node => {
      if (node) return () => { focusOutcome.current = node.contains(document.activeElement) }
    }}>
      <h3 className="font-semibold text-base sm:text-lg mb-3">
        {i18n.t('Write a Review')}
      </h3>
      <p className="text-sm text-ink-dim mb-4">{productName}</p>

      <div className="mb-4">
        <label className="block text-sm font-medium mb-2">{i18n.t('Your Rating')}</label>
        <Stars rating={rating} interactive={!pending} onChange={setRating} size="lg" />
      </div>

      <div className="mb-4">
        <label className="block text-sm font-medium mb-2">{i18n.t('Your Review (optional)')}</label>
        <Textarea
          rows={3}
          readOnly={pending}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={i18n.t('Share your experience with this product...')}
          className="resize-y min-h-[80px]"
        />
        <p className="text-xs text-ink-dim mt-1 text-end">{comment.length}/1000</p>
      </div>

      {submission?.status === 'failed' && <p role="alert" className="text-sm text-red-600 mb-3">{submission.error}</p>}

      <Button
        onClick={pending ? undefined : handleSubmit}
        aria-busy={pending}
        aria-disabled={pending || rating === 0}
        disabled={rating === 0}
        className="w-full sm:w-auto"
      >
        {pending ? i18n.t('Submitting...') : i18n.t('Submit Review')}
      </Button>
    </div>
  )
}

export { Stars }
