import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useLocation, useSearchParams, useNavigate } from 'react-router-dom'
import { useCart } from '../contexts/CartContext'
import { Seo } from '../components/Seo'
import { Button } from '../components/Button'
import { InvoiceButtons } from '../components/InvoiceButtons'
import { ReviewPopup } from '../components/ReviewPopup'
import { ButtonLink, SplitPage } from '../components/shop/ShopPage'
import { useLingui } from '@lingui/react'
import { useAuth } from '../contexts/AuthContext'
import { getPaymentStatus, hasPendingSubmission, subscribeSubmissions } from '../lib/api/checkout'
import { canTrack, getConsent, savedGrant, subscribeConsent } from '../lib/consent'
import { events, purchaseReported, resumeTracking } from '../lib/events'
import { cartSnapshot } from '../lib/pricing'
import { buyNowUrl } from '../lib/buyNow'
import type { OrderStatus } from '../lib/config'
import { customerStatusLabel } from '../lib/orderLabels'

export function PaymentReturn() {
  const [params] = useSearchParams()
  const { key, state } = useLocation()
  return <PaymentResult key={key} params={params} sig={state?.sig || ''} />
}

function PaymentResult({ params, sig }: { params: URLSearchParams; sig: string }) {
  const { i18n } = useLingui()
  const { user, checkSession } = useAuth()
  const [countdown, setCountdown] = useState(8)
  const [popupDismissed, setPopupDismissed] = useState(() => window.history.state?.reviewDismissed === true)
  const heading = useRef<HTMLHeadingElement>(null)
  // The review opens by itself, so the browser has no button to return focus to.
  const dismissReview = useCallback(() => {
    setPopupDismissed(true)
    if (document.activeElement === document.body || document.activeElement?.closest('dialog')) heading.current?.focus()
  }, [])
  const navigate = useNavigate()
  const { items, clearCart } = useCart()
  const consent = useSyncExternalStore(subscribeConsent, getConsent)
  const submitting = useSyncExternalStore(subscribeSubmissions, hasPendingSubmission)

  const initialStatus = params.get('status') || ''
  const id = Number(params.get('order_id'))
  const orderId = Number.isSafeInteger(id) && id > 0 ? String(id) : ''
  const invoice = orderId && <InvoiceButtons id={Number(orderId)} sig={user ? undefined : sig} />
  const tracking = `/orders/${orderId}/tracking`
  const [direct, setDirect] = useState<string>()
  const [paidAddress, setPaidAddress] = useState<number | null>()
  const [orderStatus, setOrderStatus] = useState<OrderStatus>()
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
          setPaidAddress(result.address_id)
          setOrderStatus(result.order_status)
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
    if (status !== 'success' || !orderId || direct || !checkSession()) return
    const key = `checkout:${orderId}:${user?.id ?? 'guest'}`
    try {
      const storage = localStorage.getItem(key) === null ? sessionStorage : localStorage
      const submitted = storage.getItem(key)
      if (!submitted) return
      storage.removeItem(key)
      // Another tab may have edited the cart while payment was being verified.
      if (submitted === cartSnapshot(items) && submitted === cartSnapshot(JSON.parse(localStorage.getItem('cart') ?? '[]'))) clearCart(items)
    } catch { /* Preserve the cart if we cannot verify which one was submitted. */ }
  }, [status, orderId, items, clearCart, direct, user?.id, checkSession])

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
  const trackOrder = (variant?: 'primary') => orderId && sig && <a href={`${tracking}#${new URLSearchParams({ sig })}`}
    onClick={event => {
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      openOrder(tracking)
    }}
    data-variant={variant} className={variant ? 'shared-button shop-button' : 'shop-link'}>{i18n.t('Track order')}</a>

  useEffect(() => {
    if (status !== 'success' || !popupDismissed || submitting) return
    if (countdown === 0) { navigate(user ? '/profile' : tracking, user ? undefined : { state: { sig } }); return }
    const timer = setTimeout(() => setCountdown(c => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [status, popupDismissed, countdown, navigate, tracking, user, sig, submitting])

  const cash = status === 'cash_on_delivery' || status === 'cash_paid'
  const cashLookup = initialStatus === 'cash_on_delivery' && orderId && sig && ['pending', 'unconfirmed', 'cancelled'].includes(status)
  const shop = <ButtonLink to="/products" variant="secondary">{i18n.t('Continue Shopping')}</ButtonLink>
  const contact = (variant?: 'secondary') => <ButtonLink to="/contact" variant={variant}>{i18n.t('Contact Us')}</ButtonLink>
  let title: string, intro: ReactNode, actions: ReactNode, links: ReactNode

  if (cash || cashLookup) {
    if (cash) {
      const paid = status === 'cash_paid'
      const fulfilment = orderStatus ?? (paid ? 'delivered' : 'confirmed')
      title = fulfilment === 'confirmed' ? i18n.t('Order confirmed') : customerStatusLabel(fulfilment)
      if (!paid && fulfilment === 'returned') intro = i18n.t('No payment due')
      else if (!paid && ['confirmed', 'packed', 'dispatched'].includes(fulfilment)) {
        intro = i18n.t('Pay the driver in cash when your order arrives.')
      } else intro = <>{i18n.t('Payment')}: {paid ? i18n.t('Paid') : i18n.t('Pending')}</>
    } else {
      title = status === 'cancelled' ? i18n.t('Order cancelled') : status === 'pending' ? i18n.t('Checking your order…') : i18n.t('Could not confirm your order')
    }
    actions = <>
      {status === 'unconfirmed' ? <Button type="button" onClick={() => setStatus('pending')}>{i18n.t('Retry')}</Button> : status !== 'pending' && trackOrder('primary')}
      {shop}
    </>
    links = status === 'unconfirmed' ? trackOrder() : confirmed && invoice
  } else if (status === 'refunded' || status === 'refund_pending') {
    title = status === 'refunded' ? i18n.t('Refunded') : i18n.t('Refund pending')
    actions = <>{trackOrder('primary')}{contact('secondary')}</>
    links = invoice
  } else if (status === 'success') {
    title = i18n.t('Payment Successful!')
    // The line keeps its place until the countdown starts.
    intro = <span className={popupDismissed && !submitting ? undefined : 'invisible'}>
      {user ? i18n.t('Opening your orders in {count, plural, one {# second} other {# seconds}}', { count: countdown })
        : i18n.t('Opening order tracking in {count, plural, one {# second} other {# seconds}}', { count: countdown })}
    </span>
    actions = <>
      {user ? <Button type="button" onClick={() => openOrder('/profile')}>{i18n.t('View Orders')}</Button> : trackOrder('primary')}
      {shop}
    </>
    links = <>{user && trackOrder()}{invoice}</>
  } else if (status === 'pending') {
    title = i18n.t('Confirming your payment…')
    intro = i18n.t('This page will update when we receive confirmation.')
    actions = <ButtonLink to="/" variant="secondary">{i18n.t('Go Home')}</ButtonLink>
  } else if (status === 'unconfirmed' || status === 'review') {
    title = status === 'review' ? i18n.t('Payment received for a closed order') : i18n.t('Payment not yet confirmed')
    intro = i18n.t('Please contact us with your order number before paying again.')
    actions = status === 'review' ? contact() : <>
      <Button type="button" onClick={() => setStatus('pending')}>{i18n.t('Check payment status')}</Button>
      {contact('secondary')}
    </>
    links = trackOrder()
  } else if (status === 'cancelled') {
    title = i18n.t('Payment Cancelled')
    intro = i18n.t('Payment was not completed. You can try again.')
    // A deleted address leaves this empty, so checkout asks for one instead of choosing another.
    const address = user && paidAddress !== undefined ? `${direct ? '&' : '?'}address=${paidAddress ?? ''}` : ''
    actions = <ButtonLink to={(direct ?? '/checkout') + address}>{i18n.t('Back to Checkout')}</ButtonLink>
    links = trackOrder()
  } else {
    title = i18n.t('Payment not confirmed')
    intro = i18n.t('Your card may have been charged. Contact us and do not pay again until we check your order.')
    actions = <>{contact()}{shop}</>
  }

  // One layout for every result keeps the heading mounted, so screen readers hear it change.
  return (
    <SplitPage headingRef={heading} title={<span aria-live="polite">{title}</span>} intro={intro} orderId={orderId}>
      <Seo title={title} />
      <div className="shop-actions">{actions}</div>
      {links && <div className="shop-links">{links}</div>}
      {status === 'success' && !popupDismissed && orderId && sig && <ReviewPopup key={user?.id} orderId={orderId} sig={sig} onClose={dismissReview} />}
    </SplitPage>
  )
}
