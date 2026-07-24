import { useEffect, useState, useRef } from 'react'
import { useSearchParams, Link, useNavigate } from 'react-router-dom'
import { useCart } from '../contexts/CartContext'
import { Seo } from '../components/Seo'
import { Button } from '../components/Button'
import { ReviewPopup } from '../components/ReviewPopup'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'
import { getPaymentStatus } from '../lib/api/checkout'

export function PaymentReturn() {
  useLingui()
  const [params] = useSearchParams()
  const [countdown, setCountdown] = useState(8)
  const [popupDismissed, setPopupDismissed] = useState(false)
  const countdownRef = useRef<ReturnType<typeof setInterval>>(undefined)
  const navigate = useNavigate()
  const { clearCart } = useCart()

  const initialStatus = params.get('status') || ''
  const orderId = params.get('order_id') || ''
  const sig = params.get('sig') || ''

  // BUG FIX: previously any non-success/non-cancelled status (in
  // particular `pending`, returned whenever UPayments captured the payment
  // but our own verification hadn't confirmed it yet at the moment of the
  // browser redirect) fell through to a hard "Something went wrong" error.
  // That caused customers to see an error message even though the money
  // was genuinely deducted and UPayments had already issued an invoice —
  // exactly the confusing situation reported by the client. `pending` is
  // now its own state: we reassure the customer and poll the order status,
  // since the asynchronous payment webhook normally confirms it within
  // seconds.
  const [status, setStatus] = useState<'success' | 'cancelled' | 'pending' | 'error'>(
    initialStatus === 'success' || initialStatus === 'cancelled' || initialStatus === 'pending'
      ? initialStatus
      : 'error'
  )

  useEffect(() => {
    if (status !== 'pending' || !orderId || !sig) return
    let cancelled = false
    let attempts = 0
    const maxAttempts = 20 // ~60s of polling (3s interval)

    const poll = async () => {
      attempts += 1
      try {
        const result = await getPaymentStatus(orderId, sig)
        if (cancelled) return
        if (result.status === 'success' || result.status === 'cancelled') {
          setStatus(result.status)
          return
        }
      } catch {
        // Ignore transient polling errors and keep trying until maxAttempts.
      }
      if (!cancelled && attempts < maxAttempts) {
        setTimeout(poll, 3000)
      }
    }

    const t = setTimeout(poll, 3000)
    return () => { cancelled = true; clearTimeout(t) }
  }, [status, orderId, sig])

  useEffect(() => {
    if (status === 'success') clearCart()
  }, [status, clearCart])

  useEffect(() => {
    if (!popupDismissed) return
    setCountdown(8)
    countdownRef.current = setInterval(() => setCountdown((c) => {
      if (c <= 1) { clearInterval(countdownRef.current); navigate('/profile'); return 0 }
      return c - 1
    }), 1000)
    return () => clearInterval(countdownRef.current)
  }, [popupDismissed, navigate])

  if (status === 'success') {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <Seo title={i18n.t('Payment Successful')} />
        <div className="text-6xl mb-4 text-success">✓</div>
        <h1 className="text-2xl font-semibold font-display mb-2">{i18n.t('Payment Successful!')}</h1>
        <p className="text-ink-dim mb-1">
          {i18n.t('Order ID')}: #{orderId}
        </p>
        {popupDismissed && (
          <p className="text-ink-dim mb-6">
            {i18n.t('Redirecting to orders page in')} {countdown} {i18n.t('seconds')}
          </p>
        )}
        <div className="flex gap-3 justify-center">
          <Button type="button" onClick={() => navigate('/profile')}>
            {i18n.t('View Orders')}
          </Button>
          <Link to="/products">
            <Button type="button" variant="secondary">
              {i18n.t('Continue Shopping')}
            </Button>
          </Link>
        </div>
        {status === 'success' && !popupDismissed && orderId && sig && (
          <ReviewPopup
            orderId={orderId}
            sig={sig}
            onClose={() => setPopupDismissed(true)}
          />
        )}
      </div>
    )
  }

  if (status === 'pending') {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <Seo title={i18n.t('Confirming Your Payment')} />
        <div className="text-6xl mb-4 text-accent animate-pulse">⏳</div>
        <h1 className="text-2xl font-semibold font-display mb-2">{i18n.t('Confirming your payment…')}</h1>
        <p className="text-ink-dim mb-1">
          {i18n.t('Order ID')}: #{orderId}
        </p>
        <p className="text-ink-dim mb-6">
          {i18n.t('If the amount was deducted from your card, your payment went through — we are just finishing the confirmation. This page will update automatically, and you will also receive a WhatsApp confirmation shortly.')}
        </p>
        <Link to="/">
          <Button type="button" variant="secondary">
            {i18n.t('Back to Home')}
          </Button>
        </Link>
      </div>
    )
  }

  if (status === 'cancelled') {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <Seo title={i18n.t('Payment Cancelled')} />
        <div className="text-6xl mb-4 text-accent">✕</div>
        <h1 className="text-2xl font-semibold font-display mb-2">{i18n.t('Payment Cancelled')}</h1>
        <p className="text-ink-dim mb-6">
          {i18n.t('Payment was not completed. You can try again.')}
        </p>
        <Link to="/checkout">
          <Button type="button">{i18n.t('Back to Checkout')}</Button>
        </Link>
      </div>
    )
  }

  return (
    <div className="max-w-lg mx-auto px-4 py-16 text-center">
      <Seo title={i18n.t('Payment Error')} />
        <div className="text-6xl mb-4 text-destructive">!</div>
      <h1 className="text-2xl font-semibold font-display mb-2">{i18n.t('Something went wrong')}</h1>
      <p className="text-ink-dim mb-6">
        {i18n.t('Please try again or contact us. If the amount was deducted from your card, do not worry — contact us with your order details and we will confirm it.')}
      </p>
      <Link to="/checkout">
        <Button type="button">{i18n.t('Back to Checkout')}</Button>
      </Link>
    </div>
  )
}
