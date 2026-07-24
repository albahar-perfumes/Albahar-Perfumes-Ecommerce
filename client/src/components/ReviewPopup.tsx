import { useState, useEffect } from 'react'
import { i18n } from '@lingui/core'
import { getPaymentOrderItems, createReview } from '../lib/api'
import { useLocale } from '../contexts/LocaleContext'
import { useAuth } from '../contexts/AuthContext'
import { Stars } from './ReviewForm'
import { Button } from './Button'
import { Textarea } from './Input'

interface OrderItem {
  product_id: number
  quantity: number
  name_en: string
  name_ar: string
}

interface ReviewPopupProps {
  orderId: string
  sig: string
  onClose: () => void
}

export function ReviewPopup({ orderId, sig, onClose }: ReviewPopupProps) {
  const [items, setItems] = useState<OrderItem[]>([])
  const [currentIdx, setCurrentIdx] = useState(0)
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState<Set<number>>(new Set())
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const { locale } = useLocale()
  const { user } = useAuth()

  useEffect(() => {
    const ac = new AbortController()
    getPaymentOrderItems(orderId, sig)
      .then((data) => {
        if (!ac.signal.aborted) setItems(data.items)
      })
      .catch(() => {
        if (!ac.signal.aborted) setLoadError(true)
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false)
      })
    return () => ac.abort()
  }, [orderId, sig])

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
        <div className="bg-surface rounded-lg p-6 max-w-md w-full text-center animate-fade-in">
          <div className="animate-pulse text-ink-dim text-sm">{i18n.t('Loading...')}</div>
        </div>
      </div>
    )
  }

  if (loadError || items.length === 0) {
    return null
  }

  if (!user) {
    return (
      <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
        <div className="bg-surface rounded-lg p-6 sm:p-8 max-w-md w-full text-center animate-fade-in relative">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 right-3 text-ink-dim hover:text-ink p-1"
            aria-label={i18n.t('Close')}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
          <div className="text-2xl mb-3">&#128274;</div>
          <h2 className="text-lg font-semibold mb-2">{i18n.t('Please log in to leave a review')}</h2>
          <Button onClick={onClose}>{i18n.t('Close')}</Button>
        </div>
      </div>
    )
  }

  const item = items[currentIdx]
  if (!item) return null

  const productName = locale === 'ar' ? item.name_ar : item.name_en
  const isLast = currentIdx === items.length - 1
  const allSubmitted = submitted.size >= items.length

  if (allSubmitted) {
    return (
      <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
        <div className="bg-surface rounded-lg p-6 sm:p-8 max-w-md w-full text-center animate-fade-in relative">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 right-3 text-ink-dim hover:text-ink p-1"
            aria-label={i18n.t('Close')}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
          <div className="text-4xl mb-3">&#127881;</div>
          <h2 className="text-lg font-semibold mb-2">{i18n.t('Thank you for your review!')}</h2>
          <p className="text-sm text-ink-dim mb-4">{i18n.t('Your feedback helps other customers.')}</p>
          <Button onClick={onClose}>{i18n.t('Close')}</Button>
        </div>
      </div>
    )
  }

  const handleSubmit = async () => {
    if (rating === 0) {
      setError(i18n.t('Please select a rating'))
      return
    }
    setError('')
    setSubmitting(true)
    try {
      const body: { product_id: number; rating: number; comment?: string } = {
        product_id: item.product_id,
        rating,
      }
      if (comment.trim()) body.comment = comment.trim()
      await createReview(body)
      const next = new Set(submitted)
      next.add(currentIdx)
      setSubmitted(next)
      setRating(0)
      setComment('')
      if (isLast) {
        setCurrentIdx(-1)
      } else {
        setCurrentIdx(currentIdx + 1)
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : ''
      if (msg.includes('already reviewed')) {
        const next = new Set(submitted)
        next.add(currentIdx)
        setSubmitted(next)
        setRating(0)
        setComment('')
        if (isLast) setCurrentIdx(-1)
        else setCurrentIdx(currentIdx + 1)
      } else {
        setError(msg || i18n.t('Failed to submit review'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-surface rounded-lg p-6 sm:p-8 max-w-md w-full animate-fade-in relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3 right-3 text-ink-dim hover:text-ink p-1"
          aria-label={i18n.t('Close')}
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>

        <div className="text-center mb-4">
          <div className="text-2xl mb-2">&#11088;</div>
          <h2 className="text-lg font-semibold">{i18n.t('How was your purchase?')}</h2>
          {items.length > 1 && (
            <p className="text-xs text-ink-dim mt-1">
              {i18n.t('Product {current} of {total}', { current: currentIdx + 1, total: items.length })}
            </p>
          )}
        </div>

        <div className="mb-4 text-center">
          <p className="text-sm font-medium">{productName}</p>
          <p className="text-xs text-ink-dim">{i18n.t('Qty: {qty}', { qty: item.quantity })}</p>
        </div>

        <div className="mb-4 flex justify-center">
          <Stars rating={rating} interactive onChange={setRating} size="lg" />
        </div>

        <div className="mb-4">
          <Textarea
            rows={2}
            maxLength={500}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={i18n.t('Share your experience (optional)...')}
            className="resize-none min-h-[60px] text-sm"
          />
        </div>

        {error && <p className="text-sm text-red-600 mb-3 text-center">{error}</p>}

        <div className="flex gap-3 justify-center">
          {!isLast && (
            <Button variant="ghost" onClick={onClose} className="text-sm">
              {i18n.t('Skip')}
            </Button>
          )}
          <Button onClick={handleSubmit} disabled={submitting || rating === 0} className="text-sm">
            {submitting ? i18n.t('Submitting...') : i18n.t('Submit Review')}
          </Button>
        </div>
      </div>
    </div>
  )
}
