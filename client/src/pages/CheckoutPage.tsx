import { useState, useEffect, useEffectEvent, useLayoutEffect, useRef, useCallback, useMemo } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useCart } from '../contexts/CartContext'
import { useSettings } from '../contexts/SettingsContext'
import { useAuth } from '../contexts/AuthContext'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { itemPrice, formatKWD, cartKey, cartLines, cartSnapshot, cartTotal } from '../lib/pricing'
import { buyNowSelection, cashAttempt, loadSelection, positiveInt, type Selection } from '../lib/buyNow'
import { productUrl } from '../lib/shopNavigation'
import { validateCoupon, initiatePayment, getMyAddresses, createAddress, estimateDeliveryFee, HttpError } from '../lib/api'
import { metaPixel } from '../lib/metaPixel'
import { ga4 } from '../lib/ga4'
import { shopImages } from '../lib/shopImages'
import { ShopIcon } from '../components/shop/ShopIcon'
import { ShopPhoto } from '../components/shop/ShopPhoto'
import { CheckoutProgress, DeliveryEstimate, OrderNavigation } from '../components/shop/CheckoutProgress'
import { CartPriceNotice, Price } from '../components/Price'
import { useCartPrices } from '../hooks/useCartPrices'
import { Input, Textarea } from '../components/Input'
import { Seo } from '../components/Seo'
import { OrderAction, OrderSummary } from '../components/OrderSummary'
import { CouponInput } from '../components/CouponInput'
import { AddressSelector, type AddressForm } from '../components/AddressSelector'
import type { Address, CartItem } from '../lib/types'
import { asLogin } from '../lib/api/core'
import { quoteShipping, shippingLines } from '../lib/api/shipping'
import { closedNote, countryAbroad, countryName, missingAbroad, tooHeavyNote } from '../lib/abroad'
import { useDestinations, useShippingCountry } from '../hooks/useShipping'
import { ExportNotice } from '../components/shop/ExportNotice'
import { countries, type ExportQuote } from '../../../server/lib/destinations'
import { i18n } from '@lingui/core'
import '../components/shop/purchase.css'

const emptyAddress: AddressForm = { label: '', street: '', city: 'Kuwait', area: '', block: '', building: '', floor: '', apartment: '' }

// Route changes unmount the form, but the order can still complete. Price refreshes
// preserve the cart snapshot; a shopper's actual cart edit starts a different one.
interface Submission {
  userId?: number
  snapshot: string
  attempt: ReturnType<typeof cashAttempt>
  phone: string
  couponCode: string
  total: number
  cash: boolean
  /** Set for a saved address. */
  addressId?: number | null
  request: ReturnType<typeof initiatePayment>
}
const pendingCash = new Map<string, Submission>()

// The gateway can return in another tab. Keep only the eight latest orders in either store.
function saveCheckout(storage: Storage, key: string, snapshot: string) {
  storage.setItem(key, snapshot)
  const saved = Object.keys(storage).filter(k => /^checkout:\d+:(guest|\d+)$/.test(k))
  saved.sort((a, b) => Number(b.split(':')[1]) - Number(a.split(':')[1]))
  for (const old of saved.slice(8)) storage.removeItem(old)
}

/** Keeps the address of a payment for Back and Reload. Nothing on the page changes, so the router need not know. */
function keepAddress(id: number) {
  const url = new URL(window.location.href)
  url.searchParams.set('address', String(id))
  window.history.replaceState(window.history.state, '', url)
}
const stockRefusal = /insufficient stock|stock conflict|one of its sizes|does not belong|CART_UNAVAILABLE/i

// A stock refresh can replace cart lines without changing the discount or sale eligibility.
function sameCouponCart(before: CartItem[], after: CartItem[]) {
  return cartSnapshot(before) === cartSnapshot(after) && before.every((item, i) => {
    const next = after[i]
    return itemPrice(item) === itemPrice(next)
      && ((item.variant ?? item.product).list_price ?? null) === ((next.variant ?? next.product).list_price ?? null)
  })
}

export function CheckoutPage() {
  useLingui()
  const { user } = useAuth()
  const [params] = useSearchParams()
  const selection = useMemo(() => buyNowSelection(params), [params])
  if (!selection && ['buy', 'variant', 'quantity'].some(key => params.has(key))) {
    return <div className="g1-shop order-page">
      <h1 className="g1-shop-title">{i18n.t('This selection is unavailable.')}</h1>
      <Link to="/products" className="g1-text-link">{i18n.t('Browse products')}</Link>
    </div>
  }
  const attemptKey = `cash:${user?.id ?? 'guest'}:${selection?.url ?? 'cart'}`
  return <Checkout key={attemptKey} attemptKey={attemptKey} selection={selection} />
}

function Checkout({ selection, attemptKey }: { selection: Selection | null; attemptKey: string }) {
  useLingui()
  const { locale } = useLocale()
  const { settings, pending: settingsPending, failed: settingsFailed, cashLimitRejected, estimateRejected, refreshCheckout, reload: reloadSettings } = useSettings()
  const { user, token, checkSession } = useAuth()
  // Another tab can log in or out before this page hears about it. Requests keep to this page's login.
  const pageToken = user && token
  const login = asLogin(pageToken)
  const cart = useCart()
  // Keep an unresolved order visible after an edit. Only its submitted revision can be cleared.
  const [submission, setSubmission] = useState(() => pendingCash.get(attemptKey))
  const [attempt] = useState(() => submission?.attempt ?? cashAttempt(attemptKey))
  const [recover, setRecover] = useState(() => !submission && !!attempt.current())
  const [checking, setChecking] = useState(false)
  useEffect(() => attempt.watch(() => setRecover(true)), [attempt])
  const [directItems, setDirectItems] = useState<CartItem[]>([])
  const refreshSelection = useCallback(async (signal?: AbortSignal) => {
    if (!selection || recover) return false
    const item = await loadSelection(selection, signal)
    if (signal?.aborted) return false
    setDirectItems(item ? [item] : [])
    return false
  }, [selection, recover])
  const items = selection ? directItems : cart.items
  const subtotal = selection ? cartTotal(items) : cart.total
  const refreshPrices = selection ? refreshSelection : cart.refreshPrices
  const prices = useCartPrices(refreshPrices, !!selection)
  const navigate = useNavigate()
  const checkoutRef = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const recoveryHeading = useRef<HTMLHeadingElement>(null)
  const pendingSummary = useRef<HTMLDivElement>(null)
  const emailInput = useRef<HTMLInputElement>(null)
  const phoneInput = useRef<HTMLInputElement>(null)
  const alert = useRef<HTMLParagraphElement>(null)
  const product = selection ? productUrl(items[0]?.product.slug || String(selection.id), selection.variantId)
    + `${selection.variantId ? '&' : '?'}quantity=${selection.quantity}` : undefined
  const edit = <Link to={product ?? '/cart'}>{product ? i18n.t('Edit selection') : i18n.t('Edit cart')}</Link>
  const [cashChosen, setCash] = useState(false)
  const [blockedPhone, setBlockedPhone] = useState('')
  const [coupon, setCoupon] = useState('')
  const [reviewBreakdown, setReviewBreakdown] = useState<'amount' | 'sale' | null>(null)
  const [applied, setApplied] = useState<{ code: string; discount: number; skipped: boolean; items: typeof items } | null>(null)
  const couponRequest = useRef(0)
  const [checkingCoupon, setCheckingCoupon] = useState(false)
  const [couponError, setCouponError] = useState('')
  const [payError, setPayError] = useState('')
  const [addresses, setAddresses] = useState<Address[]>([])
  const [chosenAddress, setSelectedAddress] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const [loadingAddr, setLoadingAddr] = useState(!!user)
  const [addressCheck, setAddressCheck] = useState(0)
  const [showAddrForm, setShowAddrForm] = useState(false)
  const [addrForm, setAddrForm] = useState(emptyAddress)
  const [addrError, setAddrError] = useState('')
  const [savingAddr, setSavingAddr] = useState(false)
  const [guestAddress, setGuestAddress] = useState<AddressForm | null>(null)
  const [guestEmail, setGuestEmail] = useState('')
  const [guestName, setGuestName] = useState('')
  const [guestEmailError, setGuestEmailError] = useState(false)
  const [phone, setPhone] = useState(user?.phone || '')
  const [phoneError, setPhoneError] = useState<'' | 'missing' | 'invalid' | 'country'>('')
  const destinations = useDestinations()
  const { shipTo: cartCountry, setCountry: setCartCountry } = useShippingCountry()
  // Another tab can change the cart country after this checkout has shown a recipient.
  const [shipTo, setShipTo] = useState(cartCountry)
  function setCountry(country: typeof shipTo) {
    setShipTo(country)
    setCartCountry(country)
  }
  // After a payment, the link holds its address. A shopper who tries again must not pay for another recipient.
  const [params] = useSearchParams()
  const [paidAddress] = useState(() => params.get('address'))
  useEffect(() => { if (paidAddress !== null && chosenAddress && chosenAddress > 0) keepAddress(chosenAddress) }, [paidAddress, chosenAddress])
  // Until the shopper chooses, use the payment address or the first address in the starting country.
  // Never pick another country for them, or another address when that one is gone.
  const suggested = paidAddress !== null ? addresses.find(a => a.id === positiveInt(paidAddress)) : addresses.find(a => countryAbroad(a) === shipTo)
  const selectedAddress = chosenAddress === null ? suggested?.id ?? null
    : chosenAddress === -1 || addresses.some(a => a.id === chosenAddress) ? chosenAddress : null
  const destination = selectedAddress === -1 ? guestAddress : selectedAddress
  const abroad = countryAbroad(selectedAddress === -1 ? guestAddress : addresses.find(a => a.id === selectedAddress))
  const cash = cashChosen && !abroad
  // Only a parcel abroad is priced by its contents.
  const parcel = abroad ? shippingLines(items) : ''
  const [latestQuote, setQuote] = useState<({ address: typeof destination; parcel: string; exported?: ExportQuote; closed?: boolean }
    & Pick<Awaited<ReturnType<typeof estimateDeliveryFee>>, 'fee' | 'is_fallback' | 'kuwait_address'>) | null>(null)
  const quote = latestQuote?.address === destination && latestQuote.parcel === parcel ? latestQuote : null
  const [quoteError, setQuoteError] = useState<typeof destination>(null)
  const [retry, setRetry] = useState(0)
  const feeFailed = !!destination && quoteError === destination
  const feeLoading = !!destination && !quote && !feeFailed

  useEffect(() => {
    if (!recover) return
    const target = recoveryHeading.current
    if (!target || (document.activeElement !== document.body && document.activeElement !== target)) return
    target.focus({ preventScroll: true })
    // Some browsers restore the old scroll position after pageshow. Keep the
    // heading visible through restoration, then yield to the shopper's first input.
    const reveal = () => {
      if (document.activeElement !== target) return
      const { top, bottom } = target.getBoundingClientRect()
      if (top < 6 || bottom > window.innerHeight - 6) target.scrollIntoView({ block: 'center', behavior: 'instant' })
    }
    const ac = new AbortController()
    const stop = () => ac.abort()
    for (const event of ['keydown', 'pointerdown', 'wheel', 'touchstart']) {
      window.addEventListener(event, stop, { signal: ac.signal, passive: true })
    }
    target.addEventListener('blur', stop, { signal: ac.signal })
    window.addEventListener('scroll', reveal, { signal: ac.signal })
    reveal()
    return stop
  }, [recover])

  useEffect(() => {
    if (!submission) return
    const frame = requestAnimationFrame(() => {
      pendingSummary.current?.focus({ preventScroll: true })
      pendingSummary.current?.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [submission])

  // Check the latest cart on refusal. Clearing a paid cart must not subscribe to the result again during navigation.
  const rejectUnavailable = useEffectEvent((snapshot: string, error: unknown) => {
    if (snapshot === cartSnapshot(items)) prices.rejectPrices(error)
  })
  // Both the submitting form and a shopper returning to it observe the same result.
  const { retryPrices } = prices
  useEffect(() => {
    if (!submission) return
    const path = window.location.pathname + window.location.search
    let active = true
    const stillHere = () => active && checkoutRef.current && window.location.pathname + window.location.search === path
    submission.request.then(result => {
      if (!stillHere()) return
      if (submission.userId !== user?.id || !checkSession()) return setSubmission(undefined)
      if (result.payment_method === 'cash_on_delivery') {
        attempt.acknowledge()
        navigate(`/payment/return?status=cash_on_delivery&order_id=${result.order_id}`, { replace: true, state: { sig: result.sig } })
      } else if (result.url) {
        if (!selection) {
          const key = `checkout:${result.order_id}:${submission.userId ?? 'guest'}`
          try { saveCheckout(localStorage, key, submission.snapshot) } catch {
            try { saveCheckout(sessionStorage, key, submission.snapshot) } catch { /* Payment can still proceed. */ }
          }
        }
        if (submission.addressId) keepAddress(submission.addressId)
        window.location.href = result.url
      } else {
        setPayError('GATEWAY')
        setSubmission(undefined)
      }
    }, error => {
      if (!stillHere()) return
      setSubmission(undefined)
      if (submission.userId !== user?.id) return
      // The page has already changed to the current login.
      if (error instanceof Error && error.message === 'LOGIN_CHANGED') return
      const raw = error instanceof TypeError ? 'NETWORK' : error instanceof Error ? error.message : 'FAILED'
      if (raw === 'CASH_STORAGE') {
        setCash(false)
        setPayError(raw)
        return
      }
      if (attempt.current() || raw === 'CASH_PENDING') {
        setRecover(true)
        setPayError(raw === 'CASH_PENDING' ? raw : 'NETWORK')
        return
      }
      if (!selection && raw === 'CART_UNAVAILABLE') {
        rejectUnavailable(submission.snapshot, error)
        return
      }
      if (raw === 'INVALID_PHONE' || raw === 'CASH_PHONE') {
        setPhone(submission.phone)
        setPhoneError('invalid')
        return
      }
      if (raw === 'INTERNATIONAL_PHONE') {
        setPhone(submission.phone)
        setPhoneError('country')
        return
      }
      if (raw === 'CASH_BLOCKED') {
        setBlockedPhone(submission.phone)
        setCash(false)
        setPhone(submission.phone)
      }
      if (raw === 'ADDRESS_CHANGED') {
        setLoadingAddr(true)
        setAddressCheck(n => n + 1)
      }
      const estimateChanged = raw === 'CHECKOUT_ESTIMATE_CHANGED'
      const breakdownChanged = raw === 'CHECKOUT_BREAKDOWN_CHANGED' || raw === 'CHECKOUT_COUPON_SALE_CHANGED'
      if (breakdownChanged) {
        setCoupon(submission.couponCode)
        setReviewBreakdown(raw === 'CHECKOUT_COUPON_SALE_CHANGED' ? 'sale' : 'amount')
      }
      const stale = breakdownChanged || raw.startsWith('COUPON_') || raw === 'MIN_ORDER_NOT_MET' || raw === 'CHECKOUT_TOTAL_CHANGED'
        || raw === 'CHECKOUT_SIZE_CHANGED' || raw === 'CHECKOUT_PRODUCT_CHANGED'
      if (stale || estimateChanged || raw === 'ADDRESS_CHANGED' || raw === 'DESTINATION_CLOSED' || raw.startsWith('EXPORT_') || raw === 'CASH_ADDRESS' || raw === 'CASH_LIMIT') {
        setQuote(null)
        setRetry(n => n + 1)
        if (raw !== 'CASH_LIMIT' && !estimateChanged) reloadSettings()
      }
      if (!selection && raw.startsWith('Insufficient stock')) {
        retryPrices()
      } else if (stale || (selection && stockRefusal.test(raw))) {
        if (selection && stockRefusal.test(raw)) setDirectItems([])
        setApplied(null)
        // The server already matched every price and size. Reloading Buy Now would discard a newly reapplied code.
        if (!breakdownChanged) retryPrices()
      }
      if (!breakdownChanged) setPayError(raw)
    })
    return () => { active = false }
  }, [submission, navigate, user?.id, reloadSettings, retryPrices, selection, attempt, checkSession])

  const cartFailed = !selection && prices.failed
  useEffect(() => {
    if (phoneError === 'invalid' || phoneError === 'country') { phoneInput.current?.focus(); return }
    if ((!payError && !reviewBreakdown && !cartFailed) || payError === 'NO_ADDRESS' || payError === 'LOAD') return
    const frame = requestAnimationFrame(() => {
      alert.current?.focus({ preventScroll: true })
      alert.current?.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [payError, phoneError, reviewBreakdown, cartFailed])

  useEffect(() => {
    if (!user?.id || !checkSession()) return
    const ac = new AbortController()
    getMyAddresses(ac.signal, { Authorization: `Bearer ${token}` }).then(a => {
      if (ac.signal.aborted) return
      setAddresses(a)
    }).catch(() => {
      if (!ac.signal.aborted) setPayError('LOAD')
    }).finally(() => { if (!ac.signal.aborted) setLoadingAddr(false) })
    return () => ac.abort()
  }, [user?.id, token, checkSession, addressCheck])

  useEffect(() => {
    if (!destination || parcel === '[]') return
    const ac = new AbortController()
    const timer = setTimeout(async () => {
      // A saved address belongs to this page's shopper. The page starts again for a new login.
      if (!checkSession()) return
      try {
        const exported = abroad && await quoteShipping(abroad, JSON.parse(parcel), ac.signal)
        const result = exported ? { fee: exported.fee ?? 0, is_fallback: false, kuwait_address: false, exported }
          : await estimateDeliveryFee(destination, undefined, ac.signal, asLogin(pageToken))
        if (!ac.signal.aborted) {
          setQuote({ address: destination, parcel, ...result })
          setQuoteError(null)
        }
      } catch (error) {
        if (ac.signal.aborted) return
        if (error instanceof HttpError && error.message === 'DESTINATION_CLOSED') {
          setQuote({ address: destination, parcel, fee: 0, is_fallback: false, kuwait_address: false, closed: true })
        } else setQuoteError(destination)
      }
    }, 500)
    return () => { clearTimeout(timer); ac.abort() }
  }, [destination, abroad, parcel, retry, pageToken, checkSession])

  const couponApplied = applied && (applied.items === items || (!selection && sameCouponCart(applied.items, items))) ? applied.code : ''
  const discount = couponApplied && applied ? applied.discount : 0
  const threshold = abroad ? quote?.exported?.freeOver : settings?.freeDeliveryThreshold
  const free = threshold != null && Math.round((subtotal - discount) * 1000) >= Math.round(threshold * 1000)
  const feeIsFallback = !free && !!quote?.is_fallback
  const effectiveFee = free || !quote ? 0 : feeIsFallback ? settings?.deliveryFee ?? quote.fee : quote.fee
  const grandTotal = Math.round((Math.max(0, subtotal - discount) + effectiveFee) * 1000) / 1000
  // Why this order cannot go to the chosen country.
  const blockedNames = quote?.exported?.blocked.map(line => {
    const product = items.find(item => item.product.id === line.product_id)?.product
    return locale === 'ar' ? product?.name_ar : product?.name_en
  }) ?? []
  const missingFor = showAddrForm ? addrForm.country : shipTo
  const exportProblem = !destination && missingFor && destinations && !destinations.some(d => d.country === missingFor) ? closedNote(missingFor)
    : !abroad || !quote ? ''
    : quote.closed ? closedNote(abroad)
    : blockedNames.length ? i18n.t('We cannot ship these products to {country}: {products}. Remove them or choose another address.', { country: countryName(abroad), products: [...new Set(blockedNames)].join(locale === 'ar' ? '، ' : ', ') })
    : quote.exported?.tooHeavy ? tooHeavyNote(abroad)
    : Math.round((subtotal - discount) * 1000) < 100 ? i18n.t('We cannot ship an order of this value abroad.') : ''
  const limit = cashLimitRejected ? undefined : settings?.cashOrderLimit
  const cashLimitError = i18n.t('Your total exceeds the cash limit. Please pay online.')
  const cashAddressError = i18n.t('Cash on delivery is only available for verified Kuwait addresses.')
  const blocked = !!blockedPhone && phone.trim() === blockedPhone
  const cashReason = abroad ? i18n.t('Cash on delivery is only available in Kuwait.') : cashLimitRejected ? cashLimitError
    : !limit || !grandTotal ? i18n.t('Cash on delivery is unavailable. Please pay online.')
    : blocked ? i18n.t('Cash on delivery is unavailable for this number. Please pay online.')
    : grandTotal > limit ? cashLimitError
    : !destination || !quote ? i18n.t('Select a Kuwait delivery address to pay in cash.')
    : !quote.kuwait_address ? cashAddressError : ''
  // An empty estimate has loaded too. Shoppers can still buy without one. Abroad, the quote brings its own estimate.
  const hasEstimate = !!abroad || (!estimateRejected && settings?.deliveryEstimate?.[locale] !== undefined)
  const totalPending = !hasEstimate || prices.pending || loadingAddr || feeLoading || feeFailed || checkingCoupon
  const zeroTotal = !totalPending && !abroad && !!quote && grandTotal === 0
  const cashRefusal = payError === 'CASH_LIMIT' || payError === 'CASH_BLOCKED'
  const needsCode = !!reviewBreakdown && !!coupon.trim() && !couponApplied
  const needsSettings = !!reviewBreakdown && !abroad && (settingsPending || settingsFailed)
  const disabled = needsCode || needsSettings || totalPending || !!prices.shortage || !!exportProblem || zeroTotal || savingAddr || showAddrForm || (cash && !!cashReason)
  const submitLabel = cash ? i18n.t('Place order') : i18n.t('Pay')
  const pixelFired = useRef(false)

  useEffect(() => {
    if (!pixelFired.current && items.length && grandTotal > 0) {
      pixelFired.current = true
      metaPixel.initiateCheckout(grandTotal)
      ga4.beginCheckout(
        grandTotal,
        items.map((item) => ({
          item_id: String(item.product.id),
          item_name: item.product.name_en,
          price: itemPrice(item),
          quantity: item.quantity,
          ...(item.variant?.name_en ? { item_variant: item.variant.name_en } : {}),
        }))
      )
    }
  }, [grandTotal, items])

  function codeError(msg: string) {
    const reasons: Record<string, string> = {
      COUPON_NOT_STARTED: i18n.t('This discount code has not started yet.'),
      COUPON_EXPIRED: i18n.t('This discount code has expired.'),
      COUPON_USAGE_EXHAUSTED: i18n.t('This discount code has reached its usage limit.'),
      COUPON_PHONE_LIMIT: i18n.t('This phone number has reached the limit for this discount code.'),
      COUPON_PHONE_REQUIRED: i18n.t('Enter your delivery phone number before applying this discount code.'),
      COUPON_SALE_ITEMS: i18n.t('This discount code does not apply to sale items.'),
      MIN_ORDER_NOT_MET: i18n.t('Minimum order not met'),
      CHECKOUT_TOTAL_CHANGED: selection ? i18n.t('The total changed. Review the price and delivery fee before paying.')
        : i18n.t('The total changed. Review your cart and delivery fee before paying.'),
      PHONE_CHANGED: i18n.t('Apply the discount code again after changing your phone number.'),
    }
    return reasons[msg] || i18n.t('This discount code is not valid.')
  }

  function paymentError(msg: string) {
    if (selection && stockRefusal.test(msg)) return i18n.t('This selection is unavailable.')
    if (/insufficient stock|stock conflict/i.test(msg)) return i18n.t('Some items in your cart are no longer available in this quantity — please adjust the sizes or quantities')
    if (/one of its sizes/i.test(msg)) return i18n.t('A product in your cart is now sold by size — please re-add it from its product page')
    switch (msg) {
      case 'NO_ADDRESS': return i18n.t('Please select a delivery address')
      case 'ADDRESS_CHANGED': return i18n.t('This address has changed. Check it before you pay.')
      case 'CART_CHANGED': return i18n.t('Your cart changed. Review products, sizes and prices before paying.')
      case 'CHECKOUT_SIZE_CHANGED': return i18n.t('A size changed. Review your order before paying.')
      case 'CHECKOUT_ESTIMATE_CHANGED': return i18n.t('The delivery estimate changed. Review it before paying.')
      case 'CHECKOUT_PRODUCT_CHANGED': return i18n.t('A product changed. Review your order before trying again.')
      case 'CASH_ADDRESS': return cashAddressError
      case 'CASH_STORAGE': return i18n.t('No order was placed. Free up browser storage for cash on delivery or pay online.')
      case 'CASH_PENDING': return i18n.t('Your cash order is processing in another tab.')
      case 'PAYMENT_BUSY': return i18n.t('Payment was not completed. You can try again.')
      case 'CASH_ATTEMPT_CONFLICT': return i18n.t('Could not confirm your order')
      case 'CASH_ATTEMPT_EXPIRED': return i18n.t('The 24-hour recovery window has ended. Contact us if you need help with this order.')
      case 'DESTINATION_CLOSED': case 'EXPORT_BLOCKED': case 'EXPORT_TOO_HEAVY': case 'EXPORT_VALUE': return i18n.t('We cannot ship this order to the selected address. Review it and try again.')
      case 'GATEWAY': case 'Payment gateway unreachable': return i18n.t('Payment gateway unreachable')
      case 'LOAD': return i18n.t('Failed to load data')
      case 'NETWORK': return i18n.t('Network error. Please try again.')
      case 'FAILED': return i18n.t('Payment failed')
      default: return msg.startsWith('COUPON_') || msg === 'MIN_ORDER_NOT_MET' || msg === 'CHECKOUT_TOTAL_CHANGED' ? codeError(msg) : msg
    }
  }

  async function applyCoupon() {
    setCouponError('')
    const request = ++couponRequest.current
    setCheckingCoupon(true)
    setApplied(null)
    try {
      const result = await validateCoupon(coupon.trim(), items, phone)
      if (request !== couponRequest.current) return
      if (result.subtotal !== subtotal) {
        await refreshPrices()
        throw new Error('CHECKOUT_TOTAL_CHANGED')
      }
      setApplied({ code: coupon.trim().toUpperCase(), discount: result.discount, skipped: result.skipped, items })
    } catch (e) {
      if (request !== couponRequest.current) return
      setCouponError(e instanceof Error ? e.message : 'COUPON_INVALID')
    } finally {
      if (request === couponRequest.current) setCheckingCoupon(false)
    }
  }

  async function saveAddress() {
    const missing = addrForm.country ? missingAbroad(addrForm.country, addrForm)
      : (['area', 'block', 'street'] as const).find(field => !addrForm[field].trim())
    if (missing) {
      setAddrError('REQUIRED')
      document.getElementById(`checkout-${missing}`)?.focus()
      return
    }
    if (!checkSession()) return
    setSavingAddr(true)
    setAddrError('')
    try {
      if (user) {
        const addr = await createAddress(addrForm, { Authorization: `Bearer ${token}` })
        setAddresses([...addresses, addr])
        setSelectedAddress(addr.id)
      } else {
        setGuestAddress(addrForm)
        setSelectedAddress(-1)
      }
      // The cart and a payment retry start from this country.
      setCountry(addrForm.country)
      setShowAddrForm(false)
      setAddrForm(emptyAddress)
      setPayError('')
    } catch (e) {
      setAddrError(e instanceof Error && e.message === 'INVALID_ADDRESS' ? e.message : 'FAILED')
    } finally {
      setSavingAddr(false)
    }
  }

  function handlePay() {
    if (pendingCash.has(attemptKey) || !checkSession()) return
    if (!user) {
      if (!guestEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail.trim())) {
        setGuestEmailError(true)
        emailInput.current?.focus()
        return
      }
    }

    if (!selectedAddress) {
      setPayError('NO_ADDRESS')
      document.getElementById('add-address')?.focus()
      return
    }

    const trimmedPhone = phone.trim()
    // Match deliveryPhone and validPhone without importing the server's database code.
    const digits = trimmedPhone.replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 15)).replace(/\D/g, '').replace(/^00/, '')
    const domesticPhone = digits.length === 8 ? `965${digits}` : digits
    if (!trimmedPhone || (!abroad && !/^[1-9]\d{7,14}$/.test(domesticPhone))) {
      setPhoneError(trimmedPhone ? 'invalid' : 'missing')
      phoneInput.current?.focus()
      return
    }

    setPayError('')
    setReviewBreakdown(null)
    setPhoneError('')
    // Paying confirms the suggested address. If it is gone afterwards, the shopper must choose again.
    setSelectedAddress(selectedAddress)
    const send = (cash_attempt?: string) => initiatePayment({
      locale,
      cash_attempt,
      buy_now: selection ? true : undefined,
      payment_method: cash ? 'cash_on_delivery' : 'online',
      items: cartLines(items),
      coupon_code: couponApplied || undefined,
      expected_coupon_skipped: couponApplied ? applied?.skipped : undefined,
      expected_total: grandTotal,
      expected_discount: discount,
      expected_shipping_fee: effectiveFee,
      expected_duties: quote?.exported?.duties,
      expected_estimate: abroad ? quote?.exported?.estimate[locale] : settings?.deliveryEstimate[locale],
      expected_prices: items.map(item => ({
        price: itemPrice(item), list_price: (item.variant ?? item.product).list_price ?? null,
        product_name_en: item.product.name_en, product_name_ar: item.product.name_ar, product_sku: item.product.sku,
        size_en: item.variant?.name_en ?? item.product.volume ?? '',
        size_ar: item.variant?.name_ar ?? item.product.volume ?? '',
      })),
      address_id: user ? (selectedAddress || undefined) : undefined,
      expected_address: addresses.find(a => a.id === selectedAddress),
      address: guestAddress ?? undefined,
      notes: notes || undefined,
      phone: trimmedPhone,
      ...(!user ? { guest_email: guestEmail.trim(), guest_name: guestName.trim() } : {}),
    }, login)
    const snapshot = cartSnapshot(items)
    const request = attempt.submit(cash, checkSession, send, selection ? undefined : { snapshot, checkCart: cart.checkoutGuard() })
    const pending = { userId: user?.id, addressId: user ? selectedAddress : undefined, phone: trimmedPhone, couponCode: couponApplied, total: grandTotal, cash, snapshot, request, attempt }
    // Finish cart bookkeeping even when the shopper leaves the route.
    if (cash) pendingCash.set(attemptKey, pending)
    request.then(result => {
      // Once settled, an absent shopper recovers the receipt via the server.
      if (cash) pendingCash.delete(attemptKey)
      if (!selection && result.payment_method === 'cash_on_delivery' && checkSession()) cart.clearCart(items)
    }, error => {
      if (cash) pendingCash.delete(attemptKey)
      if (error instanceof Error && error.message === 'CASH_LIMIT') refreshCheckout('cashLimit')
      if (!abroad && error instanceof Error && error.message === 'CHECKOUT_ESTIMATE_CHANGED') refreshCheckout('estimate')
    })
    setSubmission(pending)
  }

  function startOver() {
    setPayError('')
    if (!attempt.acknowledge()) return
    if (!selection) cart.syncCart()
    setRecover(false)
    heading.current?.focus()
  }

  async function checkCash() {
    if (checking || !checkSession()) return
    const path = window.location.href
    setChecking(true)
    try {
      const receipt = await attempt.recover(guestEmail.trim(), phone.trim(), checkSession, login)
      if (!checkoutRef.current || path !== window.location.href || !checkSession()) return
      if (receipt) {
        if (!attempt.acknowledge()) return setPayError('')
        if (!selection) attempt.clearSubmittedCart(items, cart.clearCart, cart.syncCart)
        navigate(`/payment/return?status=cash_on_delivery&order_id=${receipt.order_id}`, { replace: true, state: { sig: receipt.sig } })
      } else startOver()
    } catch (error) {
      if (error instanceof Error && error.message === 'LOGIN_CHANGED') return
      setPayError(error instanceof HttpError && error.status === 410 ? 'CASH_ATTEMPT_EXPIRED'
        : error instanceof Error && error.message === 'CASH_PENDING' ? 'CASH_PENDING' : 'CASH_ATTEMPT_CONFLICT')
    } finally { setChecking(false) }
  }

  const emptySelection = !!selection && !submission && !recover && !items.length
  const loadingSelection = emptySelection && prices.pending && !prices.failed && !stockRefusal.test(payError)
  useLayoutEffect(() => {
    // A failed lookup replaces the entire form. The restored total may now be in the footer.
    if (emptySelection && !loadingSelection && document.activeElement === document.body && window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
  }, [emptySelection, loadingSelection])
  if (!submission && !loadingSelection && (recover || items.length === 0)) {
    if (selection || recover) return <div ref={checkoutRef} className="g1-shop order-page" data-recovery={recover || undefined} aria-busy={prices.pending && !prices.failed}>
      <Seo title={i18n.t('Checkout')} />
      <OrderNavigation product={product} />
      <div className="order-head">
        <h1 ref={heading} tabIndex={-1} className="g1-shop-title">{i18n.t('Checkout')}</h1>
        <CheckoutProgress current={recover ? 'payment' : 'delivery'} direct={!!selection} />
      </div>
      {recover ? <section className="order-summary grid gap-4 max-w-lg">
        <h2 tabIndex={-1} ref={recoveryHeading}>{i18n.t('Cash on delivery')}</h2>
        <p>{i18n.t('Check your previous cash order before ordering again.')}</p>
        {!user && payError !== 'CASH_ATTEMPT_EXPIRED' && <>
          <label>{i18n.t('Email *')}<Input type="email" dir="ltr" required autoComplete="email" value={guestEmail} onChange={e => setGuestEmail(e.target.value)} /></label>
          <label>{i18n.t('Contact Phone')} *<Input type="tel" dir="ltr" required autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} /></label>
        </>}
        {payError && <p role="alert" tabIndex={-1} ref={alert}>{paymentError(payError)}</p>}
        {payError === 'CASH_ATTEMPT_EXPIRED' ? <button type="button" className="g1-buy" onClick={startOver}>{i18n.t('Start a new order')}</button>
          : <button type="button" className="g1-buy" disabled={checking || (!user && (!guestEmail.trim() || !phone.trim()))} onClick={checkCash}>
          {checking ? i18n.t('Checking your order…') : i18n.t('Check payment status')}
        </button>}
      </section> : stockRefusal.test(payError) ? <>
        <p role="alert" tabIndex={-1} ref={alert}>{i18n.t('This selection is unavailable.')}</p>
        {prices.failed && <CartPriceNotice {...prices} />}
      </> : prices.failed ? <CartPriceNotice {...prices} />
        : <p role="alert" tabIndex={-1} ref={alert}>{i18n.t('This selection is unavailable.')}</p>}
    </div>
    return (
      <div className="g1-shop order-page">
        <Seo title={i18n.t('Checkout')} />
        <OrderNavigation />
        <h1 className="g1-shop-title mb-4" ref={alert} tabIndex={-1}>{i18n.t('No items to checkout')}</h1>
        <Link to="/products" className="g1-text-link">
          {i18n.t('Browse products')}
        </Link>
      </div>
    )
  }

  // An open address form shows the estimate of its own country. Before there is an address, use the country from the cart.
  const estimateFor = showAddrForm ? addrForm.country : destination ? abroad : shipTo
  const useQuote = estimateFor === abroad && (quote?.exported || quote?.closed || payError === 'CHECKOUT_ESTIMATE_CHANGED')
  const estimate = useQuote ? quote?.exported?.estimate : destinations?.find(d => d.country === estimateFor)?.estimate
  const deliveryReady = hasEstimate && !!destination && !showAddrForm && !feeLoading && !feeFailed && !exportProblem && !guestEmailError && !phoneError
  return (
    <div ref={checkoutRef} className="g1-shop order-page">
      <Seo title={i18n.t('Checkout')} />
      <OrderNavigation product={product} />
      <div className="order-head">
        <h1 ref={heading} tabIndex={-1} className="g1-shop-title">{i18n.t('Checkout')}</h1>
        <CheckoutProgress current={submission || deliveryReady ? 'payment' : 'delivery'} direct={!!selection} />
      </div>

      {/* Reserve the form's space so a delayed refusal does not move the footer. */}
      {submission && <div className="order-summary order-processing">
        <div className="order-heading">
          <h2>{submission.cash ? i18n.t('Cash on delivery') : i18n.t('Pay online')}</h2>
          {edit}
        </div>
        <div ref={pendingSummary} tabIndex={-1} className="order-action order-pending" role="status">
          <div><span>{i18n.t('Total')}</span><bdi dir="ltr">{formatKWD(submission.total)}</bdi></div>
          <button type="button" disabled className="g1-buy" aria-label={`${i18n.t('Processing...')} ${formatKWD(submission.total)}`}>{i18n.t('Processing...')}</button>
        </div>
      </div>}
      {/* Reserve the actual form, including guest fields and translated labels, while the size loads. */}
      {loadingSelection && <>
        <div role="status" className="order-loading" aria-label={i18n.t('Loading...')}><span>{i18n.t('Loading...')}</span></div>
        <div className="order-layout order-processing" aria-hidden="true">
          <div className="grid gap-6">
            <div className="store-skeleton w-1/2" /><div className="store-skeleton min-h-12" />
            <div className="store-skeleton w-1/2" /><div className="store-skeleton min-h-24" />
          </div>
          <div className="order-summary min-h-72" />
        </div>
      </>}
      <div className="order-layout" data-account={!!user || undefined} inert={!!submission || loadingSelection} aria-hidden={!!submission || loadingSelection}>
        <div className="order-form">
          {estimateFor || !estimateRejected ? <DeliveryEstimate abroad={estimateFor && (estimate ?? null)} />
            : settingsFailed && <p role="alert">{i18n.t('Failed to load data')}{' '}
              <button type="button" className="min-h-11 underline" onClick={reloadSettings}>{i18n.t('Retry')}</button>
            </p>}
          <div className="order-heading">
            <h2>{i18n.t('Contact Information')}</h2>
            {!user && <span className="text-sm text-ink-muted">{i18n.t('Guest checkout')}</span>}
          </div>
          <div className="order-contact">
            {!user && <>
              <div>
                <label htmlFor="guest-email">{i18n.t('Email *')}</label>
                <Input ref={emailInput} id="guest-email" type="email" dir="ltr" value={guestEmail} required autoComplete="email"
                  onChange={e => { setGuestEmail(e.target.value); setGuestEmailError(false) }} aria-describedby={guestEmailError ? 'email-error' : undefined}
                  placeholder={i18n.t('Email *')} aria-invalid={guestEmailError} />
                {guestEmailError && <span role="alert" id="email-error">{i18n.t('Valid email is required')}</span>}
              </div>
              <label>{i18n.t('Name')}
                <Input value={guestName} onChange={e => setGuestName(e.target.value)} autoComplete="name" />
              </label>
            </>}
            <div>
              <label htmlFor="contact-phone">{i18n.t('Contact Phone')} *</label>
              <Input ref={phoneInput} type="tel" dir="ltr" id="contact-phone" value={phone} required autoComplete="tel" aria-invalid={!!phoneError}
                aria-describedby={phoneError ? 'phone-error' : undefined}
                onChange={e => {
                  setPhone(e.target.value); setPhoneError('')
                  if (payError === 'CASH_BLOCKED') setPayError('')
                  couponRequest.current++; setCheckingCoupon(false)
                  if (applied) {
                    setApplied(null)
                    setCouponError('PHONE_CHANGED')
                  }
                }} placeholder={abroad ? countries[abroad].dial : i18n.t('+965 ** *** ****')} />
              {phoneError && <span role="alert" id="phone-error">{phoneError === 'country' ? i18n.t('Enter a phone number with its country code, such as {code}.', { code: abroad ? countries[abroad].dial : '+965' })
                : phoneError === 'invalid' ? i18n.t('Enter a valid delivery phone number.') : i18n.t('Phone number is required for delivery')}</span>}
            </div>
          </div>
          <AddressSelector
            destinations={destinations ?? []}
            addresses={addresses}
            loadingAddr={loadingAddr}
            showAddrForm={showAddrForm}
            addrForm={addrForm}
            addrError={addrError === 'REQUIRED' || addrError === 'INVALID_ADDRESS' ? addrForm.country ? i18n.t('Fill in the required address fields.') : i18n.t('Area, street and block are required') : addrError && i18n.t('Save failed')}
            savingAddr={savingAddr}
            selectedAddress={selectedAddress}
            guestAddress={guestAddress}
            onToggleForm={() => {
              setShowAddrForm(!showAddrForm); setAddrError('')
              if (addrForm === emptyAddress && shipTo) setAddrForm({ ...emptyAddress, country: shipTo, city: '' })
            }}
            onAddrFormChange={form => {
              setAddrForm(form)
              if (addrError !== 'REQUIRED' || (form.country ? !missingAbroad(form.country, form) : form.area.trim() && form.block.trim() && form.street.trim())) setAddrError('')
            }}
            onSaveAddress={saveAddress}
            onSelectAddress={id => {
              if (id !== selectedAddress) {
                setQuote(null); setQuoteError(null); setPayError(''); setSelectedAddress(id)
                setCountry(countryAbroad(id === -1 ? guestAddress : addresses.find(a => a.id === id)))
              }
            }}
          />
          {feeFailed && <p role="alert">{i18n.t('Failed to load data')}{' '}
            <button type="button" className="min-h-11 underline" onClick={() => { setQuoteError(null); setQuote(null); setRetry(n => n + 1) }}>
              {i18n.t('Retry')}
            </button>
          </p>}
          {exportProblem && <p role="alert">{exportProblem}</p>}
          <details className="order-details">
            <summary>{i18n.t('Notes')}<ShopIcon name="down" /></summary>
            <Textarea value={notes} onChange={e => setNotes(e.target.value)} aria-label={i18n.t('Notes')}
              placeholder={i18n.t('Any notes for your order?')} rows={3} />
          </details>
          <fieldset className="order-payment">
            <legend>{i18n.t('Payment method')}</legend>
            <label>
              <input type="radio" name="payment" checked={!cash} disabled={zeroTotal} onChange={() => { setCash(false); setPayError('') }} />
              {i18n.t('Pay online')} <ShopIcon name="card" />
            </label>
            <label>
              <input type="radio" name="payment" checked={cash} disabled={!!cashReason} aria-describedby="cash-info" onChange={() => { setCash(true); setPayError('') }} />
              {i18n.t('Cash on delivery')} <ShopIcon name="cash" />
            </label>
            <div id="cash-info" className="text-sm text-ink-muted" aria-live="polite">
              <p>
                {limit != null && <>{i18n.t('Cash limit')}: <bdi dir="ltr">{formatKWD(limit)}</bdi></>}
                {cashLimitRejected && settingsFailed && <button className="min-h-[44px] underline" type="button" onClick={reloadSettings}>{i18n.t('Retry')}</button>}
              </p>
              {hasEstimate && !zeroTotal && cashReason && <p ref={cashRefusal ? alert : undefined} role={cashRefusal ? 'alert' : undefined} tabIndex={-1}>{cashReason}</p>}
            </div>
          </fieldset>
          {payError && !cashRefusal && !(zeroTotal && payError === 'CASH_STORAGE') &&
            <p role="alert" tabIndex={-1} ref={alert} className="text-sm">{paymentError(payError)}</p>}
        </div>
        <aside className="order-summary" aria-labelledby="summary-title">
          <div className="order-review">
            <div className="order-heading">
              <h2 id="summary-title">{i18n.t('Order summary')}</h2>
              {edit}
            </div>
            <ul className="order-lines">
              {loadingSelection && <li className="order-line-placeholder" />}
              {items.map(item => {
                const { product, variant, quantity } = item
                const size = variant ? (locale === 'ar' ? variant.name_ar : variant.name_en) : product.volume
                return <li key={cartKey(product.id, variant?.id)}>
                  <ShopPhoto src={shopImages(product.images)[0]} size={64} />
                  <div><h3>{locale === 'ar' ? product.name_ar : product.name_en}</h3>
                    <span>{size && <><bdi>{size}</bdi> · </>}{i18n.t('Qty')}: {quantity.toLocaleString(locale)}</span>
                  </div>
                  <div className="g1-price"><Price item={{ price: itemPrice(item), list_price: (variant ?? product).list_price }} quantity={quantity} /></div>
                </li>
              })}
            </ul>
          </div>
          <CartPriceNotice {...prices} ref={cartFailed && !payError && !reviewBreakdown ? alert : undefined} />
          {(needsCode || reviewBreakdown === 'amount') && <p role="alert" tabIndex={-1} ref={payError ? undefined : alert} className="text-sm">
            {reviewBreakdown === 'sale' ? i18n.t('The sale items this code covers have changed. Apply the code again or clear it, then review your order.')
              : needsCode ? i18n.t('The discount or delivery fee changed. Apply the code again or clear it, then review your order.')
              : i18n.t('The discount or delivery fee changed. Review your order before trying again.')}
          </p>}
          {needsSettings && settingsFailed && <p>{i18n.t('Failed to load data')}{' '}
            <button type="button" className="min-h-11 underline" onClick={reloadSettings}>{i18n.t('Retry')}</button>
          </p>}
          <CouponInput
            coupon={coupon}
            onCouponChange={v => { couponRequest.current++; setCheckingCoupon(false); setCoupon(v); setCouponError(''); setApplied(null) }}
            onApply={prices.pending ? undefined : applyCoupon}
            couponError={couponError ? codeError(couponError) : ''}
            couponApplied={couponApplied}
          />
          {couponApplied && applied?.skipped && <p className="text-sm text-primary-text">{i18n.t('This discount code does not apply to sale items.')}</p>}
          {zeroTotal && <p role="alert" className="text-sm">{discount > 0
            ? i18n.t('Your total must be greater than zero. Change or remove the discount code to continue.')
            : i18n.t('Your total must be greater than zero. Choose a different product to continue.')}</p>}
          <OrderSummary subtotal={subtotal} discount={discount} effectiveFee={effectiveFee} feeIsFallback={feeIsFallback}
            feeLoading={feeLoading} addressSelected={selectedAddress !== null && !feeFailed && !exportProblem} />
          {quote?.exported && !exportProblem && <ExportNotice quote={quote.exported} total={grandTotal} />}
          <OrderAction total={grandTotal}>
            <button type="button" className="g1-buy" disabled={disabled} onClick={handlePay} aria-label={`${submitLabel} ${formatKWD(grandTotal)}`}>
              {submitLabel}<ShopIcon name="arrow" />
            </button>
          </OrderAction>
        </aside>
      </div>
    </div>
  )
}
