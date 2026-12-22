import { useState, useEffect } from 'react'
import { i18n } from '@lingui/core'
import { getPaymentOrderItems, createReview, createGuestReview, HttpError } from '../lib/api'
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
  variant_name_en: string | null
  variant_name_ar: string | null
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
  const [failed, setFailed] = useState(false)
  const [outcome, setOutcome] = useState<'received' | 'duplicate' | null>(null)
  const [loading, setLoading] = useState(true)
  const { locale } = useLocale()
  const { user } = useAuth()

  useEffect(() => {
    const ac = new AbortController()
    getPaymentOrderItems(orderId, sig)
      .then((data) => {
        // A purchase can include multiple sizes of the same reviewable product.
        if (!ac.signal.aborted) setItems(data.items.filter((item, index, rows) => rows.findIndex(row => row.product_id === item.product_id) === index))
      })
      .catch(() => { /* An unavailable review should not block order tracking. */ })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false)
      })
    return () => ac.abort()
  }, [orderId, sig])

  useEffect(() => {
    if (loading) return
    if (!items.length) onClose()
    else if (currentIdx >= items.length) {
      const t = setTimeout(() => onClose(), 4000)
      return () => clearTimeout(t)
    }
  }, [loading, currentIdx, items.length, onClose])

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
        <div className="bg-surface rounded-lg p-6 max-w-md w-full text-center animate-fade-in">
          <div className="animate-pulse text-ink-dim text-sm">{i18n.t('Loading...')}</div>
        </div>
      </div>
    )
  }

  if (!items.length) return null
  const previous = items[currentIdx - 1]
  const notice = previous && outcome && <div role="status" className="mb-4 text-sm wrap-anywhere">
    {items.length > 1 && <strong dir="auto">{locale === 'ar' ? previous.name_ar : previous.name_en}</strong>}
    <p>{outcome === 'received' ? i18n.t('We received your review. It will appear once approved.')
      : i18n.t('You already reviewed this product')}</p>
  </div>
  if (currentIdx >= items.length) {
    return (
      <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
        <div key="result" className="bg-surface rounded-lg p-6 sm:p-8 max-w-md w-full max-h-full overflow-y-auto text-center animate-fade-in relative">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 right-3 text-ink-dim hover:text-ink p-1"
            aria-label={i18n.t('Close')}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
          {notice}
          <Button onClick={onClose}>{i18n.t('Close')}</Button>
        </div>
      </div>
    )
  }

  const item = items[currentIdx]
  const variant = locale === 'ar' ? item.variant_name_ar : item.variant_name_en
  const productName = [locale === 'ar' ? item.name_ar : item.name_en, variant].filter(Boolean).join(' · ')
  const isLast = currentIdx === items.length - 1

  const handleSubmit = async () => {
    if (!rating || submitting) return
    setFailed(false)
    setSubmitting(true)
    try {
      if (user) {
        const body: { product_id: number; rating: number; comment?: string } = {
          product_id: item.product_id,
          rating,
        }
        if (comment.trim()) body.comment = comment.trim()
        await createReview(body)
      } else {
        const body: { order_id: string; sig: string; product_id: number; rating: number; comment?: string } = {
          order_id: orderId,
          sig,
          product_id: item.product_id,
          rating,
        }
        if (comment.trim()) body.comment = comment.trim()
        await createGuestReview(body)
      }
      setOutcome('received')
    } catch (e: unknown) {
      if (!(e instanceof HttpError && e.status === 409)) {
        setFailed(true)
        return
      }
      setOutcome('duplicate')
    } finally {
      setSubmitting(false)
    }
    setRating(0)
    setComment('')
    setCurrentIdx(currentIdx + 1)
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      {/* Start each product at the confirmation, but keep the scroll position on retry. */}
      <div key={item.product_id} className="bg-surface rounded-lg p-6 sm:p-8 max-w-md w-full max-h-full overflow-y-auto animate-fade-in relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3 right-3 text-ink-dim hover:text-ink p-1"
          aria-label={i18n.t('Close')}
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>

        <div className="text-center mb-4">
          {notice}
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

        {failed && <p role="alert" className="text-sm text-red-600 mb-3 text-center">{i18n.t('Failed to submit review')}</p>}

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
