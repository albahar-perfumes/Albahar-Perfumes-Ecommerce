import { useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useCart } from '../contexts/CartContext'
import { useSettings } from '../contexts/SettingsContext'
import { useAuth } from '../contexts/AuthContext'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { itemPrice, formatKWD, cartKey, cartLines, cartSnapshot } from '../lib/pricing'
import { validateCoupon, initiatePayment, getMyAddresses, createAddress, estimateDeliveryFee } from '../lib/api'
import { metaPixel } from '../lib/metaPixel'
import { ga4 } from '../lib/ga4'
import { measurePurchaseBar } from '../lib/purchaseBar'
import { ProductImage } from '../components/ProductImage'
import { CartPriceNotice, Price } from '../components/Price'
import { useCartPrices } from '../hooks/useCartPrices'
import { Input, Textarea } from '../components/Input'
import { Seo } from '../components/Seo'
import { Button } from '../components/Button'
import { OrderSummary } from '../components/OrderSummary'
import { CouponInput } from '../components/CouponInput'
import { AddressSelector, type AddressForm } from '../components/AddressSelector'
import type { Address } from '../lib/types'
import { i18n } from '@lingui/core'

const emptyAddress: AddressForm = { label: '', street: '', city: 'Kuwait', area: '', block: '', building: '', floor: '', apartment: '' }

export function CheckoutPage() {
  const { user } = useAuth()
  return <Checkout key={user?.id ?? 'guest'} />
}

function Checkout() {
  useLingui()
  const { locale } = useLocale()
  const { settings, reload: reloadSettings } = useSettings()
  const { user } = useAuth()
  const { items, total: subtotal, refreshPrices, clearCart } = useCart()
  const prices = useCartPrices()
  const navigate = useNavigate()
  const checkoutRef = useRef<HTMLDivElement>(null)
  const restoreEstimateFocus = useRef(false)
  const [cash, setCash] = useState(false)
  const [blockedPhone, setBlockedPhone] = useState('')
  const [coupon, setCoupon] = useState('')
  const [applied, setApplied] = useState<{ code: string; discount: number; skipped: boolean; items: typeof items } | null>(null)
  const couponRequest = useRef(0)
  const [checkingCoupon, setCheckingCoupon] = useState(false)
  const [couponError, setCouponError] = useState('')
  const [paying, setPaying] = useState(false)
  const [payError, setPayError] = useState('')
  const [addresses, setAddresses] = useState<Address[]>([])
  const [selectedAddress, setSelectedAddress] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const [loadingAddr, setLoadingAddr] = useState(!!user)
  const [showAddrForm, setShowAddrForm] = useState(false)
  const [addrForm, setAddrForm] = useState(emptyAddress)
  const [addrError, setAddrError] = useState('')
  const [savingAddr, setSavingAddr] = useState(false)
  const [guestAddress, setGuestAddress] = useState<AddressForm | null>(null)
  const [guestEmail, setGuestEmail] = useState('')
  const [guestName, setGuestName] = useState('')
  const [guestEmailError, setGuestEmailError] = useState('')
  const [phone, setPhone] = useState(user?.phone || '')
  const [phoneError, setPhoneError] = useState('')
  const destination = selectedAddress === -1 ? guestAddress : selectedAddress
  const [quote, setQuote] = useState<({ address: typeof destination } & Awaited<ReturnType<typeof estimateDeliveryFee>>) | null>(null)
  const [quoteError, setQuoteError] = useState<typeof destination>(null)
  const [retry, setRetry] = useState(0)
  const feeFailed = !!destination && quoteError === destination
  const feeLoading = !!destination && quote?.address !== destination && !feeFailed

  useEffect(() => {
    if (!user?.id) return
    const ac = new AbortController()
    getMyAddresses(ac.signal).then(a => {
      if (ac.signal.aborted) return
      setAddresses(a)
      setSelectedAddress(a[0]?.id ?? null)
    }).catch(() => {
      if (!ac.signal.aborted) setPayError(i18n.t('Failed to load data'))
    }).finally(() => { if (!ac.signal.aborted) setLoadingAddr(false) })
    return () => ac.abort()
  }, [user?.id])

  useEffect(() => {
    if (!destination) return
    const ac = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const result = await estimateDeliveryFee(destination, undefined, ac.signal)
        if (!ac.signal.aborted) {
          setQuote({ address: destination, ...result })
          setQuoteError(null)
        }
      } catch {
        if (!ac.signal.aborted) setQuoteError(destination)
      }
    }, 500)
    return () => { clearTimeout(timer); ac.abort() }
  }, [destination, retry])

  const couponApplied = applied?.items === items ? applied.code : ''
  const discount = couponApplied && applied ? applied.discount : 0
  const threshold = settings?.freeDeliveryThreshold
  const free = threshold != null && Math.round((subtotal - discount) * 1000) >= Math.round(threshold * 1000)
  const feeIsFallback = !free && quote?.address === destination && quote.is_fallback
  const effectiveFee = free || quote?.address !== destination ? 0 : feeIsFallback ? settings?.deliveryFee ?? quote.fee : quote.fee
  const grandTotal = Math.round((Math.max(0, subtotal - discount) + effectiveFee) * 1000) / 1000
  const limit = settings?.cashOrderLimit
  const cashLimitError = i18n.t('Your total exceeds the cash limit. Please pay online.')
  const cashAddressError = i18n.t('Cash on delivery is only available for verified Kuwait addresses.')
  const cashReason = !limit || !grandTotal ? i18n.t('Cash on delivery is unavailable. Please pay online.')
    : blockedPhone && phone.trim() === blockedPhone ? i18n.t('Cash on delivery is unavailable for this number. Please pay online.')
    : grandTotal > limit ? cashLimitError
    : !destination || quote?.address !== destination ? i18n.t('Select a Kuwait delivery address to pay in cash.')
    : !quote.kuwait_address ? cashAddressError : ''
  const disabled = prices.pending || paying || loadingAddr || feeLoading || feeFailed || checkingCoupon || savingAddr || showAddrForm || (cash && !!cashReason)
  const submitLabel = paying ? i18n.t('Processing...') : cash ? i18n.t('Place order') : i18n.t('Pay')
  const pixelFired = useRef(false)

  useEffect(() => {
    if (!pixelFired.current && grandTotal > 0) {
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
      CHECKOUT_TOTAL_CHANGED: i18n.t('The total changed. Review your cart and delivery fee before paying.'),
      PHONE_CHANGED: i18n.t('Apply the discount code again after changing your phone number.'),
    }
    return reasons[msg] || i18n.t('This discount code is not valid.')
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
    if (!addrForm.street.trim() || !addrForm.area.trim() || !addrForm.block.trim()) {
      setAddrError(i18n.t('Area, street and block are required'))
      return
    }
    setSavingAddr(true)
    setAddrError('')
    try {
      if (user) {
        const addr = await createAddress(addrForm)
        setAddresses([...addresses, addr])
        setSelectedAddress(addr.id)
      } else {
        setGuestAddress(addrForm)
        setSelectedAddress(-1)
      }
      setShowAddrForm(false)
      setAddrForm(emptyAddress)
      setPayError('')
    } catch (e) {
      setAddrError(e instanceof Error ? e.message : i18n.t('Save failed'))
    } finally {
      setSavingAddr(false)
    }
  }

  async function handlePay() {
    if (!user) {
      if (!guestEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail.trim())) {
        setGuestEmailError(i18n.t('Valid email is required'))
        return
      }
    }

    if (!selectedAddress) {
      setPayError(i18n.t('Please select a delivery address'))
      return
    }

    const trimmedPhone = phone.trim()
    if (!trimmedPhone) {
      setPhoneError(i18n.t('Phone number is required for delivery'))
      return
    }

    setPaying(true)
    setPayError('')
    // The browser can change routes before React detaches the checkout form.
    const checkoutPath = window.location.pathname
    const stillHere = () => checkoutRef.current !== null && window.location.pathname === checkoutPath
    try {
      const result = await initiatePayment({
        locale,
        payment_method: cash ? 'cash_on_delivery' : 'online',
        items: cartLines(items),
        coupon_code: couponApplied || undefined,
        expected_total: grandTotal,
        expected_prices: items.map(item => ({ price: itemPrice(item), list_price: (item.variant ?? item.product).list_price ?? null })),
        address_id: user ? (selectedAddress || undefined) : undefined,
        address: guestAddress ?? undefined,
        notes: notes || undefined,
        phone: trimmedPhone || undefined,
        ...(!user ? { guest_email: guestEmail.trim(), guest_name: guestName.trim() } : {}),
      })
      if (result.payment_method === 'cash_on_delivery') clearCart(items)
      if (!stillHere()) return
      if (result.payment_method === 'cash_on_delivery') {
        navigate(`/payment/return?status=cash_on_delivery&order_id=${result.order_id}`, { replace: true, state: { sig: result.sig } })
      } else if (result.url) {
        try {
          sessionStorage.setItem(`checkout:${result.order_id}`, cartSnapshot(items))
        } catch { /* A payment can proceed even if the cart cannot be saved. */ }
        window.location.href = result.url
      } else {
        setPayError(i18n.t('Payment gateway unreachable'))
        setPaying(false)
      }
    } catch (e) {
      if (!stillHere()) return
      // Server stock/intake messages are technical: show them localized.
      const raw = e instanceof Error ? e.message : ''
      if (raw === 'CASH_BLOCKED') {
        setBlockedPhone(trimmedPhone)
        setCash(false)
      } else if (raw === 'CASH_PHONE') {
        setPhoneError(i18n.t('Enter a valid delivery phone number.'))
      } else if (raw === 'CASH_ADDRESS' || raw === 'CASH_LIMIT') {
        setQuote(null)
        setRetry(n => n + 1)
        reloadSettings()
        setPayError(raw === 'CASH_LIMIT' ? cashLimitError : cashAddressError)
      } else if (raw.startsWith('COUPON_') || raw === 'MIN_ORDER_NOT_MET' || raw === 'CHECKOUT_TOTAL_CHANGED') {
        setApplied(null)
        setQuote(null)
        setRetry(n => n + 1)
        setPayError(raw)
        reloadSettings()
        try { await refreshPrices() } catch { setPayError(i18n.t('Failed to load products')) }
      } else if (/insufficient stock|stock conflict/i.test(raw)) {
        setPayError(i18n.t('Some items in your cart are no longer available in this quantity — please adjust the sizes or quantities'))
      } else if (/one of its sizes/i.test(raw)) {
        setPayError(i18n.t('A product in your cart is now sold by size — please re-add it from its product page'))
      } else {
        setPayError(e instanceof Error ? e.message : i18n.t('Payment failed'))
      }
      setPaying(false)
    }
  }

  if (items.length === 0) {
    return (
      <div className="text-center py-12">
        <Seo title={i18n.t('Checkout')} />
        <p className="text-ink-dim mb-4">{i18n.t('No items to checkout')}</p>
        <Link to="/products" className="text-primary hover:underline">
          {i18n.t('Browse products')}
        </Link>
      </div>
    )
  }

  const deliveryEstimate = settings?.deliveryEstimate?.[locale]
  return (
    <div ref={checkoutRef} className="max-w-3xl mx-auto px-4 py-8">
      <Seo title={i18n.t('Checkout')} />
      <h1 className="text-2xl font-semibold font-display mb-6">{i18n.t('Checkout')}</h1>
      <CartPriceNotice {...prices} />

      <div className="space-y-4 mb-6">
        {items.map((item) => (
          <div key={cartKey(item.product.id, item.variant?.id)} className="flex flex-wrap items-center gap-4 border-b border-border pb-4">
            <div className="w-16 h-16 bg-surface rounded shrink-0 overflow-hidden">
              <ProductImage images={item.product.images} alt={locale === 'ar' ? item.product.name_ar : item.product.name_en} />
            </div>
            <div className="min-w-0 flex-[1_1_5rem] [overflow-wrap:anywhere]">
              <p className="font-semibold">{locale === 'ar' ? item.product.name_ar : item.product.name_en}</p>
              {item.variant && (
                <p className="text-xs text-ink-dim">{locale === 'ar' ? item.variant.name_ar : item.variant.name_en}</p>
              )}
              <p className="text-sm text-ink-dim">{i18n.t('Qty')}: {item.quantity}</p>
            </div>
            <p className="max-w-full font-bold [overflow-wrap:anywhere]"><Price item={item.variant ?? item.product} quantity={item.quantity} /></p>
          </div>
        ))}
      </div>

      <div key={deliveryEstimate} role="region" aria-label={i18n.t('Delivery estimate')} tabIndex={deliveryEstimate ? 0 : undefined}
        ref={node => {
          if (!node) return
          if (restoreEstimateFocus.current) node.focus({ preventScroll: true })
          return () => { restoreEstimateFocus.current = document.activeElement === node }
        }}
        className="h-[2lh] overflow-y-auto [overflow-wrap:anywhere] mb-2 text-ink-muted">
        {deliveryEstimate}
      </div>
      <OrderSummary
        subtotal={subtotal}
        discount={discount}
        effectiveFee={effectiveFee}
        feeIsFallback={feeIsFallback}
        feeLoading={feeLoading}
        grandTotal={grandTotal}
        addressSelected={selectedAddress !== null && !feeFailed}
      />

      {feeFailed && <p className="text-destructive">{i18n.t('Failed to load data')} <button type="button" className="underline" onClick={() => { setQuoteError(null); setQuote(null); setRetry(n => n + 1) }}>{i18n.t('Retry')}</button></p>}
      <CouponInput
        coupon={coupon}
        onCouponChange={(v) => { couponRequest.current++; setCheckingCoupon(false); setCoupon(v); setCouponError(''); setApplied(null) }}
        onApply={applyCoupon}
        couponError={couponError ? codeError(couponError) : ''}
        couponApplied={couponApplied}
      />
      {couponApplied && applied?.skipped && <p className="mb-4 text-primary-text">{i18n.t('This discount code does not apply to sale items.')}</p>}

      {!user && (
        <div className="mb-6 p-4 border border-border rounded-md space-y-3">
          <h3 className="font-semibold">{i18n.t('Contact Information')}</h3>
          <Input
            type="email"
            value={guestEmail}
            onChange={(e) => { setGuestEmail(e.target.value); setGuestEmailError('') }}
            placeholder={i18n.t('Email *')}
            autoComplete="email"
          />
          {guestEmailError && <p className="text-destructive text-sm">{guestEmailError}</p>}
          <Input
            type="text"
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
            placeholder={i18n.t('Name')}
            autoComplete="name"
          />
          <p className="text-xs text-ink-dim">{i18n.t('Continue as guest — no password needed')}</p>
        </div>
      )}

      <AddressSelector
        addresses={addresses}
        loadingAddr={loadingAddr}
        showAddrForm={showAddrForm}
        addrForm={addrForm}
        addrError={addrError}
        savingAddr={savingAddr}
        selectedAddress={selectedAddress}
        guestAddress={guestAddress}
        onToggleForm={() => { setShowAddrForm(!showAddrForm); setAddrError('') }}
        onAddrFormChange={setAddrForm}
        onSaveAddress={saveAddress}
        onSelectAddress={(id) => {
          if (id !== selectedAddress) { setQuote(null); setQuoteError(null); setSelectedAddress(id) }
        }}
      />

      <div className="mb-6">
        <h3 className="font-semibold mb-2">{i18n.t('Contact Phone')}</h3>
        <Input
          type="tel"
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value); setPhoneError('')
            couponRequest.current++; setCheckingCoupon(false)
            if (applied) {
              setApplied(null)
              setCouponError('PHONE_CHANGED')
            }
          }}
          placeholder={i18n.t('+965 ** *** ****')}
        />
        {phoneError && <p className="text-destructive text-sm mt-1">{phoneError}</p>}
      </div>

      <div className="mb-6">
        <h3 className="font-semibold mb-2">{i18n.t('Notes')}</h3>
        <Textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={i18n.t('Any notes for your order?')}
          rows={3}
        />
      </div>

      <fieldset className="mb-6" disabled={paying}>
        <legend className="font-semibold mb-1">{i18n.t('Payment method')}</legend>
        <label className="flex gap-3 min-h-11 items-center cursor-pointer">
          <input type="radio" name="payment" checked={!cash} onChange={() => { setCash(false); setPayError('') }} />
          {i18n.t('Pay online')}
        </label>
        <label className="flex gap-3 min-h-11 items-center flex-wrap has-disabled:text-ink-muted has-enabled:cursor-pointer">
          <input type="radio" name="payment" checked={cash} disabled={!!cashReason} aria-describedby="cash-info" onChange={() => { setCash(true); setPayError('') }} />
          {i18n.t('Cash on delivery')}
        </label>
        <div id="cash-info" className="text-sm text-ink-muted" aria-live="polite">
          {limit != null && <p>{i18n.t('Cash limit')}: <bdi>{formatKWD(limit)}</bdi></p>}
          {cashReason && <p>{cashReason}</p>}
        </div>
      </fieldset>
      {payError && <p role="alert" className="text-destructive text-sm mb-4">
        {payError.startsWith('COUPON_') || payError === 'MIN_ORDER_NOT_MET' || payError === 'CHECKOUT_TOTAL_CHANGED' ? codeError(payError) : payError}
      </p>}
      <div className="hidden md:block">
        <Button
          type="button"
          className="w-full min-h-[48px]"
          onClick={handlePay}
          disabled={disabled}
        >
          {submitLabel} {formatKWD(grandTotal)}
        </Button>
      </div>

      <div ref={measurePurchaseBar} className={`mobile-purchase md:hidden fixed left-0 right-0 z-40 bg-surface border-t border-border px-4 py-3 ${(paying || loadingAddr) ? 'opacity-60' : ''}`}>
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <span className="text-xs text-ink-dim">{i18n.t('Total')}</span>
            <p className="text-primary font-bold text-lg leading-tight">{formatKWD(grandTotal)}</p>
          </div>
          <Button
            type="button"
            onClick={handlePay}
            disabled={disabled}
            className="min-h-[48px]"
          >
            {submitLabel}
          </Button>
        </div>
      </div>
      <div className="md:hidden h-16" />
    </div>
  )
}
