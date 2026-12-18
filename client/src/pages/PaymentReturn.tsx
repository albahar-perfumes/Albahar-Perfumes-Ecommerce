import { useEffect, useState } from 'react'
import { useSearchParams, Link, useNavigate } from 'react-router-dom'
import { useCart } from '../contexts/CartContext'
import { Seo } from '../components/Seo'
import { Button } from '../components/Button'
import { InvoiceButtons } from '../components/InvoiceButtons'
import { ReviewPopup } from '../components/ReviewPopup'
import { useLingui } from '@lingui/react'
import { useAuth } from '../contexts/AuthContext'
import { getPaymentStatus, getPaymentOrderItems } from '../lib/api/checkout'
import { metaPixel } from '../lib/metaPixel'
import { ga4 } from '../lib/ga4'

export function PaymentReturn() {
  const [params] = useSearchParams()
  return <PaymentResult key={params.toString()} params={params} />
}

function PaymentResult({ params }: { params: URLSearchParams }) {
  const { i18n } = useLingui()
  const { user } = useAuth()
  const [countdown, setCountdown] = useState(8)
  const [popupDismissed, setPopupDismissed] = useState(false)
  const navigate = useNavigate()
  const { clearCart } = useCart()

  const initialStatus = params.get('status') || ''
  const orderId = params.get('order_id') || ''
  const sig = params.get('sig') || ''
  const invoice = orderId && <div><InvoiceButtons id={Number(orderId)} sig={user ? undefined : sig} /></div>
  const tracking = `/orders/${Number(orderId)}/tracking?${new URLSearchParams({ sig })}`
  const trackOrder = orderId && sig && <Link to={tracking} className="inline-flex items-center min-h-11 px-4 text-primary-text font-semibold underline">{i18n.t('Track order')}</Link>

  const [status, setStatus] = useState<Awaited<ReturnType<typeof getPaymentStatus>>['status'] | 'error' | 'unconfirmed'>(
    ['success', 'pending', 'cancelled', 'review', 'cash_on_delivery', 'cash_paid', 'refunded', 'refund_pending'].includes(initialStatus) && orderId && sig ? 'pending'
      : initialStatus === 'cancelled' ? 'cancelled' : 'error'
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
    if (status !== 'success' || !orderId) return
    // uPayments has confirmed the payment server-side (return callback
    // verification or webhook → upi_status='paid') before we get here, so this
    // is the authoritative moment to report the purchase — not a button click.
    const key = `purchase:${orderId}`
    try {
      if (localStorage.getItem(key)) return
      localStorage.setItem(key, '1')
    } catch { /* Storage is optional in private browsing. */ }
    clearCart()
    getPaymentOrderItems(orderId, sig)
      .then((order) => {
        const ga4Items = order.items.map((item) => ({
          item_id: String(item.product_id),
          item_name: item.name_en,
          price: item.unit_price,
          quantity: item.quantity,
          ...(item.variant_name_en ? { item_variant: item.variant_name_en } : {}),
        }))
        const value = order.total != null
          ? order.total
          : ga4Items.length > 0
            ? ga4Items.reduce((sum, i) => sum + i.price * (i.quantity ?? 1), 0)
            : undefined
        ga4.purchase(orderId, value, ga4Items)
        metaPixel.purchase(value ?? 0, orderId)
      })
      .catch(() => {
        // Order details unavailable — still report the conversion with what we know.
        ga4.purchase(orderId, undefined, [])
        metaPixel.purchase(0, orderId)
      })
  }, [status, orderId, sig, clearCart])

  useEffect(() => {
    if (!popupDismissed) return
    if (countdown === 0) { navigate(user ? '/profile' : tracking); return }
    const timer = setTimeout(() => setCountdown(c => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [popupDismissed, countdown, navigate, tracking, user])

  if (status === 'cash_on_delivery' || status === 'cash_paid' || (initialStatus === 'cash_on_delivery' && orderId && sig && ['pending', 'unconfirmed', 'cancelled'].includes(status))) {
    const title = status === 'cash_paid' ? i18n.t('Delivered') : status === 'cash_on_delivery' ? i18n.t('Order confirmed') : status === 'cancelled' ? i18n.t('Order cancelled')
      : status === 'pending' ? i18n.t('Checking your order…') : i18n.t('Could not confirm your order')
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <Seo title={title} />
        <h1 className="text-2xl font-semibold font-display mb-2" aria-live="polite">
          {status === 'pending' ? <><span className="sr-only">{title}</span><span aria-hidden="true" className="block mx-auto w-48 h-8 bg-surface-raised rounded-sm" /></> : title}
        </h1>
        <p className="mb-2">{i18n.t('Order ID')}: <bdi>#{orderId}</bdi></p>
        {status === 'cash_on_delivery' && <p className="text-ink-muted">{i18n.t('Pay the driver in cash when your order arrives.')}</p>}
        {status === 'cash_paid' && <p>{i18n.t('Payment')}: {i18n.t('Paid')}</p>}
        {(status === 'cash_on_delivery' || status === 'cash_paid') && invoice}
        {status === 'unconfirmed' && <Button onClick={() => setStatus('pending')}>{i18n.t('Retry')}</Button>}
        {status !== 'pending' && trackOrder}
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
        {popupDismissed && (
          <p className="text-ink-dim mb-6">
            {user ? i18n.t('Redirecting to orders page in') : i18n.t('Opening order tracking in')} {countdown} {i18n.t('seconds')}
          </p>
        )}
        <div className="flex flex-wrap gap-3 justify-center">
          {trackOrder}
          {user && <Button type="button" onClick={() => navigate('/profile')}>{i18n.t('View Orders')}</Button>}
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
