import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { i18n } from '@lingui/core'
import { useAuth } from '../contexts/AuthContext'
import { getMyReviewStatus } from '../lib/api'
import type { Product } from '../lib/types'
import { getReview, keepReviewDraft, reconcileReview, submitReview, subscribeReviewSubmissions } from '../lib/reviewSubmission'
import { Button } from './Button'
import { Textarea } from './Input'

interface ReviewFormProps {
  product: Product
  productName: string
}

const scrollKeys = new Set([' ', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'])

function revealFocusedControl(control: HTMLElement, keyboardScroll: boolean, region = control) {
  const reveal = () => {
    if (document.activeElement === control) region.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }
  reveal()
  if (!keyboardScroll) return
  // A keyboard scroll can outlast the form's own scroll. Let a new scroll take precedence.
  const ac = new AbortController()
  let timer: number
  const cancel = () => { clearTimeout(timer); ac.abort() }
  const afterScroll = () => {
    clearTimeout(timer)
    timer = window.setTimeout(() => { cancel(); reveal() }, 100)
  }
  const options = { signal: ac.signal, once: true }
  afterScroll()
  document.addEventListener('scroll', afterScroll, { signal: ac.signal })
  document.addEventListener('keydown', event => {
    if (!event.defaultPrevented && scrollKeys.has(event.key) && !(event.key === ' ' && control instanceof HTMLButtonElement)) cancel()
  }, { signal: ac.signal })
  document.addEventListener('pointerdown', cancel, options)
  document.addEventListener('wheel', cancel, options)
  control.addEventListener('blur', cancel, options)
  return cancel
}

function Stars({ rating, interactive, onChange, size = 'md' }: {
  rating: number
  interactive?: boolean
  onChange?: (r: number) => void
  size?: 'sm' | 'md' | 'lg'
}) {
  const [hover, setHover] = useState(0)
  const s = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-8 h-8' : 'w-6 h-6'
  const label = (count: number) => i18n.t('{count} out of 5 stars', { count })

  return (
    <div className="flex min-w-0 max-w-full flex-wrap gap-0.5" dir="ltr" role={onChange ? 'group' : 'img'}
      aria-label={onChange ? i18n.t('Your Rating') : label(rating)} onKeyDown={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= (hover || rating)
        const icon = <svg aria-hidden="true" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" className={`${s} text-star`}>
          <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
        </svg>
        if (!onChange) return <span key={star}>{icon}</span>
        return (
          <button
            key={star}
            type="button"
            disabled={!interactive}
            className="grid min-h-11 min-w-11 place-items-center enabled:cursor-pointer enabled:hover:scale-110 transition-transform"
            onPointerEnter={event => { if (interactive && event.pointerType === 'mouse') setHover(star) }}
            onPointerLeave={() => setHover(0)}
            onClick={(e) => { e.stopPropagation(); setHover(0); onChange(star) }}
            aria-label={label(star)}
            aria-pressed={rating === star}
          >
            {icon}
          </button>
        )
      })}
    </div>
  )
}

export function ReviewForm({ product, productName }: ReviewFormProps) {
  const { user, token, checkSession } = useAuth()
  const userId = user?.id
  const productId = product.id
  const key = `${userId}:${productId}`
  const review = useSyncExternalStore(subscribeReviewSubmissions, () => getReview(key, product))
  const submission = review?.submission
  const draft = review?.draft ?? { rating: 0, comment: '' }
  const { rating, comment } = draft
  const edit = (change: Partial<typeof draft>) => {
    keepReviewDraft(key, product, { ...draft, ...change })
  }
  const [status, setStatus] = useState<'pending' | 'approved' | null>()
  const submitting = submission === 'sending'
  const busy = submitting || status === undefined
  const result = submission && submission !== 'sending' && submission !== 'failed' ? submission : status
  const focusWithin = useRef(false)
  const keyboardScroll = useRef(false)
  const pointerReady = useRef(false)
  const spaceReady = useRef(false)
  const actions = useRef<HTMLDivElement>(null)
  const notice = useRef<HTMLParagraphElement>(null)

  useLayoutEffect(() => {
    if (result && focusWithin.current && notice.current) {
      focusWithin.current = false
      notice.current.focus({ preventScroll: true })
      return revealFocusedControl(notice.current, keyboardScroll.current)
    } else if (actions.current && document.activeElement instanceof HTMLButtonElement && actions.current.contains(document.activeElement)) {
      return revealFocusedControl(document.activeElement, keyboardScroll.current, actions.current)
    }
  }, [result, submission])

  useEffect(() => {
    // Another tab can log in or out before this page hears about it. The shopper and the token must match too.
    if (!userId || !checkSession()) return
    const ac = new AbortController()
    getMyReviewStatus(productId, ac.signal, { Authorization: `Bearer ${token}` }).then(value => {
      if (ac.signal.aborted) return
      setStatus(value)
      reconcileReview(key, value)
    }).catch(() => {
      // A failed lookup should not block submission. The server rejects duplicates.
      if (!ac.signal.aborted) setStatus(null)
    })
    return () => ac.abort()
  }, [key, productId, userId, token, checkSession])

  if (!userId) {
    return (
      <div className="bg-surface rounded-lg p-4 sm:p-6 text-center">
        <p className="text-sm text-ink-dim">{i18n.t('Please log in to leave a review')}</p>
      </div>
    )
  }

  if (status === undefined && !submission) return <div role="status" aria-label={i18n.t('Loading...')} className="h-16 bg-surface" />
  if (result) {
    return <p role="status" ref={notice} tabIndex={-1} className="scroll-mt-4 scroll-mb-[76px] md:scroll-mb-20 bg-surface rounded-lg p-4 sm:p-6 text-center text-sm text-ink">
      {result === 'submitted' ? i18n.t('We received your review. It will appear once approved.')
        : result === 'changed' ? i18n.t('This product has changed. Your review was not saved.')
        : result === 'pending' ? i18n.t('Pending approval') : i18n.t('You already reviewed this product')}
    </p>
  }

  return (
    <div className="bg-surface rounded-lg p-4 sm:p-6"
      onKeyDown={event => {
        if (!event.defaultPrevented && scrollKeys.has(event.key)) keyboardScroll.current = true
      }}
      onFocus={() => { focusWithin.current = true }} onBlur={() => { focusWithin.current = false }}>
      <h3 className="font-semibold text-base sm:text-lg mb-3">
        {i18n.t('Write a Review')}
      </h3>
      <p className="text-sm text-ink-dim mb-4">{productName}</p>

      <div className="mb-4">
        <p className="text-sm font-medium mb-2">{i18n.t('Your Rating')}</p>
        <Stars key={submitting ? 'sending' : 'editing'} rating={rating} interactive={!submitting} onChange={rating => edit({ rating })} size="lg" />
      </div>

      <div className="mb-4">
        <label htmlFor="product-review-comment" className="block text-sm font-medium mb-2">{i18n.t('Your Review (optional)')}</label>
        <Textarea
          id="product-review-comment"
          rows={3}
          maxLength={1000}
          readOnly={submitting}
          value={comment}
          onChange={(e) => edit({ comment: e.target.value })}
          placeholder={i18n.t('Share your experience with this product...')}
          className="resize-y min-h-[80px]"
        />
        <p className="text-xs text-ink-dim mt-1 text-end">{comment.length}/1000</p>
      </div>

      <div ref={actions} className="scroll-mt-2 scroll-mb-[76px] md:scroll-mb-20">
        {submission === 'failed' && <p role="alert" className="text-sm text-primary-text font-semibold mb-3">{i18n.t('Failed to submit review')}</p>}
        <Button
          onPointerDown={() => { pointerReady.current = !busy; keyboardScroll.current = false }}
          onClick={event => {
            if (busy || (event.detail && !pointerReady.current) || !checkSession()) return
            // An overlapping press must not become a retry when released after an error.
            pointerReady.current = spaceReady.current = false
            void submitReview(key, product, { Authorization: `Bearer ${token}` })
          }}
          onKeyDown={event => {
            if (!event.repeat && event.key === ' ') spaceReady.current = !busy
            if ((busy || event.repeat) && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
          }}
          onKeyUp={event => {
            if (event.key === ' ' && !spaceReady.current) event.preventDefault()
          }}
          disabled={rating === 0}
          aria-disabled={busy || undefined}
          aria-busy={busy || undefined}
          className="w-full sm:w-auto"
        >
          {submitting ? i18n.t('Submitting...') : i18n.t('Submit Review')}
        </Button>
      </div>
    </div>
  )
}

export { Stars }
