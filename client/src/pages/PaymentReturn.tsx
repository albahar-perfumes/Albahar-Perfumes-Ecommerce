import { useEffect, useState, useSyncExternalStore } from 'react'
import { useLocation, useSearchParams, Link, useNavigate } from 'react-router-dom'
import { useCart } from '../contexts/CartContext'
import { Seo } from '../components/Seo'
import { Button } from '../components/Button'
import { InvoiceButtons } from '../components/InvoiceButtons'
import { ReviewPopup } from '../components/ReviewPopup'
import { useLingui } from '@lingui/react'
import { useAuth } from '../contexts/AuthContext'
import { getPaymentStatus, hasPendingSubmission, subscribeSubmissions } from '../lib/api/checkout'
import { canTrack, getConsent, savedGrant, subscribeConsent } from '../lib/consent'
import { events, purchaseReported, resumeTracking } from '../lib/events'
import { cartSnapshot } from '../lib/pricing'
import { buyNowUrl } from '../lib/buyNow'

export function PaymentReturn() {
  const [params] = useSearchParams()
  const { key, state } = useLocation()
  return <PaymentResult key={key} params={params} sig={state?.sig || ''} />
}

function PaymentResult({ params, sig }: { params: URLSearchParams; sig: string }) {
  const { i18n } = useLingui()
  const { user } = useAuth()
  const [countdown, setCountdown] = useState(8)
  const [popupDismissed, setPopupDismissed] = useState(() => window.history.state?.reviewDismissed === true)
  const navigate = useNavigate()
  const { items, clearCart } = useCart()
  const consent = useSyncExternalStore(subscribeConsent, getConsent)
  const submitting = useSyncExternalStore(subscribeSubmissions, hasPendingSubmission)

  const initialStatus = params.get('status') || ''
  const id = Number(params.get('order_id'))
  const orderId = Number.isSafeInteger(id) && id > 0 ? String(id) : ''
  const invoice = orderId && <div><InvoiceButtons id={Number(orderId)} sig={user ? undefined : sig} /></div>
  const tracking = `/orders/${orderId}/tracking`
  const [direct, setDirect] = useState<string>()
  const [status, setStatus] = useState<Awaited<ReturnType<typeof getPaymentStatus>>['status'] | 'error' | 'unconfirmed'>(
    ['success', 'pending', 'cancelled', 'review', 'cash_on_delivery', 'cash_paid', 'refunded', 'refund_pending'].includes(initialStatus) && orderId && sig ? 'pending'
      : 'error'
  )

  useEffect(() => {
    if (status !== 'pending' || !orderId || !sig) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    let attempts = 0
    const maxAttempts = 20 // ~60s of polling (3s interval)

    const poll = async () => {
      attempts += 1
      try {
        const result = await getPaymentStatus(orderId, sig)
        if (cancelled) return
        if (result.status !== 'pending') {
          const item = result.buy_now
          if (item) setDirect(buyNowUrl(item.product_id, item.quantity, item.variant_id ?? undefined))
          setStatus(result.status)
          return
        }
      } catch {
        // Retry transient failures until the confirmation window ends.
      }
      if (cancelled) return
      if (attempts < maxAttempts) timer = setTimeout(poll, 3000)
      else setStatus('unconfirmed')
    }

    timer = setTimeout(poll, 0)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [status, orderId, sig])

  useEffect(() => {
    if (status !== 'success' || !orderId || direct) return
    // Only clear the cart this tab submitted, even when tracking is off.
    const key = `checkout:${orderId}`
    try {
      const submitted = sessionStorage.getItem(key)
      if (!submitted) return
      sessionStorage.removeItem(key)
      if (submitted === cartSnapshot(items)) clearCart(items)
    } catch { /* Preserve the cart if we cannot verify which one was submitted. */ }
  }, [status, orderId, items, clearCart, direct])

  const confirmed = ['success', 'cash_on_delivery', 'cash_paid'].includes(status)
  // An active page can report while a review is submitting. Only reloading
  // after a withdrawal needs to wait for the form to finish.
  useEffect(() => {
    if (confirmed && consent === 'accepted' && canTrack()) void events.purchase(orderId, sig)
  }, [confirmed, consent, orderId, sig])

  const needsRefresh = confirmed && consent === 'accepted' && !canTrack() && !purchaseReported(orderId)
  useEffect(() => {
    if (needsRefresh && !submitting && (status !== 'success' || popupDismissed)) resumeTracking(popupDismissed)
  }, [needsRefresh, status, popupDismissed, submitting])

  function openOrder(path: string) {
    const state = path === tracking ? { sig } : {}
    // Keep the signed retry off the URL when leaving during a review POST.
    const retry = needsRefresh ? { orderId, sig, grant: savedGrant() } : undefined
    navigate(path, { state: { ...state, retry } })
  }
  // A new tab cannot inherit router state. The fragment stays out of HTTP requests.
  const trackOrder = orderId && sig && <a href={`${tracking}#${new URLSearchParams({ sig })}`}
    onClick={event => {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      openOrder(tracking)
    }}
    className="inline-flex items-center min-h-11 px-4 text-primary-text font-semibold underline">{i18n.t('Track order')}</a>

  useEffect(() => {
    if (status !== 'success' || !popupDismissed || submitting) return
    if (countdown === 0) { navigate(user ? '/profile' : tracking, user ? undefined : { state: { sig } }); return }
    const timer = setTimeout(() => setCountdown(c => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [status, popupDismissed, countdown, navigate, tracking, user, sig, submitting])

  if (status === 'cash_on_delivery' || status === 'cash_paid' || (initialStatus === 'cash_on_delivery' && orderId && sig && ['pending', 'unconfirmed', 'cancelled'].includes(status))) {
    const title = status === 'cash_paid' ? i18n.t('Delivered') : status === 'cash_on_delivery' ? i18n.t('Order confirmed') : status === 'cancelled' ? i18n.t('Order cancelled')
      : status === 'pending' ? i18n.t('Checking your order…') : i18n.t('Could not confirm your order')
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center min-h-[calc(100svh-var(--g1-header-height))]">
        <Seo title={title} />
        <h1 className="text-2xl font-semibold font-display mb-2" aria-live="polite">
          {status === 'pending' ? <><span className="sr-only">{title}</span><span aria-hidden="true" className="block mx-auto w-48 h-8 bg-surface-raised rounded-sm" /></> : title}
        </h1>
        <p className="mb-2">{i18n.t('Order ID')}: <bdi>#{orderId}</bdi></p>
        <div className="min-h-36">
          {status === 'cash_on_delivery' && <p className="text-ink-muted">{i18n.t('Pay the driver in cash when your order arrives.')}</p>}
          {status === 'cash_paid' && <p>{i18n.t('Payment')}: {i18n.t('Paid')}</p>}
          {(status === 'cash_on_delivery' || status === 'cash_paid') && invoice}
          {status === 'unconfirmed' && <Button onClick={() => setStatus('pending')}>{i18n.t('Retry')}</Button>}
          {status !== 'pending' && trackOrder}
        </div>
        <div className="mt-4"><Link to="/products" className="inline-flex min-h-11 items-center text-primary-text underline">{i18n.t('Continue Shopping')}</Link></div>
      </div>
    )
  }

  if (status === 'refunded' || status === 'refund_pending') {
    const heading = status === 'refunded' ? i18n.t('Refunded') : i18n.t('Refund pending')
    return <div className="max-w-lg mx-auto px-4 py-16 text-center">
      <Seo title={heading} />
      <h1 className="text-2xl font-display mb-2">{heading}</h1>
      <p>{i18n.t('Order ID')}: <bdi>#{orderId}</bdi></p>
      {invoice}
      {trackOrder}
      <Link className="inline-flex items-center min-h-11 text-primary-text underline" to="/contact">{i18n.t('Contact Us')}</Link>
    </div>
  }

  if (status === 'success') {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <Seo title={i18n.t('Payment Successful')} />
        <div className="text-6xl mb-4 text-success">✓</div>
        <h1 className="text-2xl font-semibold font-display mb-2">{i18n.t('Payment Successful!')}</h1>
        <p className="text-ink-dim mb-1">
          {i18n.t('Order ID')}: #{orderId}
        </p>
        {invoice}
        {popupDismissed && !submitting && (
          <p className="text-ink-dim mb-6">
            {user ? i18n.t('Redirecting to orders page in') : i18n.t('Opening order tracking in')} {countdown} {i18n.t('seconds')}
          </p>
        )}
        <div className="flex flex-wrap gap-3 justify-center">
          {trackOrder}
          {user && <Button type="button" onClick={() => openOrder('/profile')}>{i18n.t('View Orders')}</Button>}
          <Link to="/products">
            <Button type="button" variant="secondary">
              {i18n.t('Continue Shopping')}
            </Button>
          </Link>
        </div>
        {!popupDismissed && orderId && sig && (
          <ReviewPopup
            orderId={orderId}
            sig={sig}
            onClose={() => setPopupDismissed(true)}
          />
        )}
      </div>
    )
  }

  if (status === 'pending' || status === 'unconfirmed' || status === 'review') {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <Seo title={i18n.t('Confirming Your Payment')} />
        <h1 className="text-2xl font-semibold font-display mb-2">{status === 'review' ? i18n.t('Payment received for a closed order') : status === 'unconfirmed' ? i18n.t('Payment not yet confirmed') : i18n.t('Confirming your payment…')}</h1>
        <p className="text-ink-dim mb-1">
          {i18n.t('Order ID')}: #{orderId}
        </p>
        <p className="text-ink-dim mb-6">
          {status === 'pending' ? i18n.t('This page will update when we receive confirmation.') : i18n.t('Please contact us with your order number before paying again.')}
        </p>
        {status === 'unconfirmed' && <Button type="button" onClick={() => setStatus('pending')}>{i18n.t('Check payment status')}</Button>}
        {status !== 'pending' && <Link className="mx-3 underline" to="/contact">{i18n.t('Contact Us')}</Link>}
        {status !== 'pending' && trackOrder}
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
        {trackOrder}
        <p className="text-ink-dim mb-6">
          {i18n.t('Payment was not completed. You can try again.')}
        </p>
        <Link className="g1-buy max-w-sm mx-auto" to={direct ?? '/checkout'}>{i18n.t('Back to Checkout')}</Link>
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
      <Link className="g1-buy max-w-sm mx-auto" to="/products">{i18n.t('Continue Shopping')}</Link>
    </div>
  )
}
