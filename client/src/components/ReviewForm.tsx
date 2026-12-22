import { useEffect, useState } from 'react'
import { i18n } from '@lingui/core'
import { useAuth } from '../contexts/AuthContext'
import { createReview, getMyReviewStatus, HttpError } from '../lib/api'
import { Button } from './Button'
import { Textarea } from './Input'

interface ReviewFormProps {
  productId: number
  productName: string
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

export function ReviewForm({ productId, productName }: ReviewFormProps) {
  const userId = useAuth().user?.id
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<'pending' | 'approved' | 'submitted' | 'duplicate' | null>()

  useEffect(() => {
    if (!userId) return
    const ac = new AbortController()
    getMyReviewStatus(productId, ac.signal).then(value => {
      if (!ac.signal.aborted) setStatus(value)
    }).catch(() => {
      // A failed lookup should not block submission. The server rejects duplicates.
      if (!ac.signal.aborted) setStatus(null)
    })
    return () => ac.abort()
  }, [productId, userId])

  if (!userId) {
    return (
      <div className="bg-surface rounded-lg p-4 sm:p-6 text-center">
        <p className="text-sm text-ink-dim">{i18n.t('Please log in to leave a review')}</p>
      </div>
    )
  }

  if (status === undefined) return <div role="status" aria-label={i18n.t('Loading...')} className="h-16 bg-surface" />
  if (status) {
    return <p role="status" className="bg-surface rounded-lg p-4 sm:p-6 text-center text-sm text-ink">
      {status === 'submitted' ? i18n.t('We received your review. It will appear once approved.')
        : status === 'pending' ? i18n.t('Pending approval') : i18n.t('You already reviewed this product')}
    </p>
  }

  const handleSubmit = async () => {
    if (rating === 0) {
      setError(i18n.t('Please select a rating'))
      return
    }
    setError('')
    setSubmitting(true)
    try {
      const body: { product_id: number; rating: number; comment?: string } = { product_id: productId, rating }
      if (comment.trim()) body.comment = comment.trim()
      await createReview(body)
      setStatus('submitted')
    } catch (e: unknown) {
      if (e instanceof HttpError && e.status === 409) setStatus('duplicate')
      else setError(i18n.t('Failed to submit review'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="bg-surface rounded-lg p-4 sm:p-6">
      <h3 className="font-semibold text-base sm:text-lg mb-3">
        {i18n.t('Write a Review')}
      </h3>
      <p className="text-sm text-ink-dim mb-4">{productName}</p>

      <div className="mb-4">
        <label className="block text-sm font-medium mb-2">{i18n.t('Your Rating')}</label>
        <Stars rating={rating} interactive onChange={setRating} size="lg" />
      </div>

      <div className="mb-4">
        <label className="block text-sm font-medium mb-2">{i18n.t('Your Review (optional)')}</label>
        <Textarea
          rows={3}
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={i18n.t('Share your experience with this product...')}
          className="resize-y min-h-[80px]"
        />
        <p className="text-xs text-ink-dim mt-1 text-end">{comment.length}/1000</p>
      </div>

      {error && <p role="alert" className="text-sm text-red-600 mb-3">{error}</p>}

      <Button
        onClick={handleSubmit}
        disabled={submitting || rating === 0}
        className="w-full sm:w-auto"
      >
        {submitting ? i18n.t('Submitting...') : i18n.t('Submit Review')}
      </Button>
    </div>
  )
}

export { Stars }
