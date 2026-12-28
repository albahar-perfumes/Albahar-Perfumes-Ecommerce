import { useState, useEffect, useRef } from 'react'
import { i18n } from '@lingui/core'
import { getPaymentOrderItems, createReview, createGuestReview, HttpError } from '../lib/api'
import { useLocale } from '../contexts/LocaleContext'
import { useAuth } from '../contexts/AuthContext'
import { Stars } from './ReviewForm'
import { Button } from './Button'
import { ShopIcon } from './shop/ShopIcon'
import { Field, FormError, SubmitButton } from './shop/ShopPage'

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
  const { user, token, checkSession } = useAuth()
  // A draft belongs to the shopper who wrote it. Another login discards it.
  const [author, setAuthor] = useState(user?.id)
  if (author !== user?.id) {
    setAuthor(user?.id)
    setRating(0)
    setComment('')
    setFailed(false)
  }
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)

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
    if (!items.length) { onClose(); return }
    if (!dialog.current?.open) dialog.current?.showModal()
    // Start each product at the confirmation. A failed submission keeps the scroll position.
    dialog.current?.scrollTo(0, 0)
    heading.current?.focus()
  }, [loading, currentIdx, items.length, onClose])

  const finished = !loading && items.length > 0 && currentIdx >= items.length
  useEffect(() => {
    if (!finished) return
    const t = setTimeout(() => dialog.current?.close(), 4000)
    return () => clearTimeout(t)
  }, [finished])

  if (loading || !items.length) return null
  const previous = items[currentIdx - 1]
  const notice = previous && outcome && <div role="status">
    {items.length > 1 && <strong dir="auto">{locale === 'ar' ? previous.name_ar : previous.name_en}</strong>}
    <p>{outcome === 'received' ? i18n.t('We received your review. It will appear once approved.')
      : i18n.t('You already reviewed this product')}</p>
  </div>

  const item = items[currentIdx]
  const variant = item && (locale === 'ar' ? item.variant_name_ar : item.variant_name_en)
  const isLast = currentIdx === items.length - 1

  const handleSubmit = async () => {
    if (!rating || submitting || !checkSession()) return
    setFailed(false)
    setSubmitting(true)
    try {
      if (user) {
        const body: { product_id: number; rating: number; comment?: string } = {
          product_id: item.product_id,
          rating,
        }
        if (comment.trim()) body.comment = comment.trim()
        await createReview(body, { Authorization: `Bearer ${token}` })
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
    <dialog ref={dialog} className="shop-review" aria-labelledby="review-title" onClose={onClose}>
      <div className="shop-review-top">
        <h2 id="review-title" ref={heading} tabIndex={-1}>{i18n.t('Rate this product')}</h2>
        <button type="button" onClick={() => dialog.current?.close()} aria-label={i18n.t('Close')}><ShopIcon name="close" /></button>
      </div>
      {notice}
      {item && <>
        {items.length > 1 && <p className="shop-review-step">{i18n.t('Product {current} of {total}', { current: currentIdx + 1, total: items.length })}</p>}
        <p className="shop-review-product"><bdi>{locale === 'ar' ? item.name_ar : item.name_en}</bdi>{variant && <> · <bdi>{variant}</bdi></>}</p>
        <Stars key={item.product_id} rating={rating} interactive onChange={setRating} size="lg" />
        <form className="shop-form" onSubmit={event => { event.preventDefault(); void handleSubmit() }}>
          <Field id="review-comment" label={i18n.t('Your comment (optional)')} rows={3} maxLength={500} value={comment} onValue={setComment} />
          {failed && <FormError>{i18n.t('Failed to submit review')}</FormError>}
          <div className="shop-form-actions">
            <SubmitButton busy={submitting} disabled={rating === 0}>{submitting ? i18n.t('Submitting...') : i18n.t('Submit Review')}</SubmitButton>
            {!isLast && <Button type="button" variant="ghost" onClick={() => dialog.current?.close()}>{i18n.t('Skip')}</Button>}
          </div>
        </form>
      </>}
    </dialog>
  )
}
