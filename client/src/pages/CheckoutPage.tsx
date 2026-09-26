import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useCart } from '../contexts/CartContext'
import { useAuth } from '../contexts/AuthContext'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { itemPrice, formatKWD, cartKey } from '../lib/pricing'
import { validateCoupon, initiatePayment, getMyAddresses, createAddress, estimateDeliveryFee } from '../lib/api'
import { metaPixel } from '../lib/metaPixel'
import { ga4 } from '../lib/ga4'
import { ProductImage } from '../components/ProductImage'
import { Input, Textarea } from '../components/Input'
import { Seo } from '../components/Seo'
import { Button } from '../components/Button'
import { OrderSummary } from '../components/OrderSummary'
import { CouponInput } from '../components/CouponInput'
import { AddressSelector } from '../components/AddressSelector'
import type { Address } from '../lib/types'
import { i18n } from '@lingui/core'

export function CheckoutPage() {
  useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const { items } = useCart()
  const [coupon, setCoupon] = useState('')
  const [discount, setDiscount] = useState(0)
  const [couponError, setCouponError] = useState('')
  const [couponApplied, setCouponApplied] = useState('')
  const [paying, setPaying] = useState(false)
  const [payError, setPayError] = useState('')
  const [addresses, setAddresses] = useState<Address[]>([])
  const [selectedAddress, setSelectedAddress] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const [loadingAddr, setLoadingAddr] = useState(false)
  const [showAddrForm, setShowAddrForm] = useState(false)
  const [addrForm, setAddrForm] = useState<{ label: string; street: string; city: string; area: string; block: string; building: string; floor: string; apartment: string; latitude?: number; longitude?: number }>({ label: '', street: '', city: 'Kuwait', area: '', block: '', building: '', floor: '', apartment: '' })
  const [addrError, setAddrError] = useState('')
  const [savingAddr, setSavingAddr] = useState(false)
  const [guestMode, setGuestMode] = useState(false)
  const [guestAddress, setGuestAddress] = useState<{ street: string; city: string; area: string; block: string; building: string; latitude?: number; longitude?: number } | null>(null)
  const [guestEmail, setGuestEmail] = useState('')
  const [guestName, setGuestName] = useState('')
  const [guestEmailError, setGuestEmailError] = useState('')
  const [phone, setPhone] = useState(user?.phone || '')
  const [phoneError, setPhoneError] = useState('')
  const [deliveryFee, setDeliveryFee] = useState<number | null>(null)
  const [feeLoading, setFeeLoading] = useState(false)
  const [feeIsFallback, setFeeIsFallback] = useState(false)

  useEffect(() => {
    if (!user) { setLoadingAddr(false); return }
    setLoadingAddr(true)
    getMyAddresses().then((a) => { setAddresses(a); if (a.length > 0) setSelectedAddress(a[0].id) }).catch((e) => {
      if (e?.name === 'AbortError') return
      console.error(e)
    }).finally(() => setLoadingAddr(false))
  }, [user])

  useEffect(() => {
    const addr: number | { area: string; block: string; street: string; building?: string; city?: string; latitude?: number; longitude?: number } | null = selectedAddress && selectedAddress > 0
      ? selectedAddress
      : selectedAddress === -1 && guestAddress
        ? guestAddress
        : null
    if (!addr) return
    setFeeLoading(true)
    const timer = setTimeout(async () => {
      try {
        const result = await estimateDeliveryFee(addr)
        setDeliveryFee(result.fee)
        setFeeIsFallback(result.is_fallback)
      } catch {
        setDeliveryFee(null)
        setFeeIsFallback(false)
      }
      setFeeLoading(false)
    }, 500)
    return () => clearTimeout(timer)
  }, [selectedAddress, guestAddress])

  const subtotal = items.reduce((sum, item) => sum + itemPrice(item) * item.quantity, 0)
  const effectiveFee = deliveryFee ?? 0
  const grandTotal = Math.max(0, subtotal - discount) + effectiveFee
  const pixelFired = useRef(false)

  useEffect(() => {
    if (!pixelFired.current && grandTotal > 0) {
      pixelFired.current = true
      metaPixel.initiateCheckout(grandTotal / 1000)
      ga4.beginCheckout(
        grandTotal / 1000,
        items.map((item) => ({
          item_id: String(item.product.id),
          item_name: item.product.name_en,
          price: itemPrice(item) / 1000,
          quantity: item.quantity,
          ...(item.variant?.name_en ? { item_variant: item.variant.name_en } : {}),
        }))
      )
    }
  }, [grandTotal, items])

  async function applyCoupon() {
    setCouponError('')
    setCouponApplied('')
    try {
      const result = await validateCoupon(coupon, subtotal)
      if (!result.valid) throw new Error(result.reason || 'COUPON_INVALID')
      if (!result.coupon) { setCouponError(i18n.t('Invalid coupon')); return }
      const c = result.coupon
      const disc = c.type === 'percentage' ? Math.round(subtotal * c.value / 100) : c.value
      setDiscount(disc)
      setCouponApplied(coupon.toUpperCase())
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to validate coupon'
      const reasons: Record<string, string> = {
        COUPON_NOT_FOUND: i18n.t('Coupon not found'),
        COUPON_INACTIVE: i18n.t('Coupon is inactive'),
        COUPON_EXPIRED: i18n.t('Coupon has expired'),
        COUPON_USAGE_EXHAUSTED: i18n.t('Coupon usage limit reached'),
        MIN_ORDER_NOT_MET: i18n.t('Minimum order not met'),
      }
      setCouponError(reasons[msg] || msg)
    }
  }

  async function saveAddress() {
    if (!addrForm.street || !addrForm.area) {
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
        setGuestAddress({ street: addrForm.street, city: addrForm.city || 'Kuwait', area: addrForm.area, block: addrForm.block, building: addrForm.building, latitude: addrForm.latitude, longitude: addrForm.longitude })
        setSelectedAddress(-1)
      }
      setShowAddrForm(false)
      setAddrForm((prev) => ({ ...prev, label: '', street: '', city: '', area: '', block: '', building: '', latitude: undefined, longitude: undefined }))
    } catch (e) {
      setAddrError(e instanceof Error ? e.message : i18n.t('Save failed'))
    } finally {
      setSavingAddr(false)
    }
  }

  async function handlePay() {
    if (!user && !guestMode) {
      setGuestMode(true)
      return
    }

    if (!user && guestMode) {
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
    try {
      const result = await initiatePayment({
        items: items.map((i) => ({
          product_id: i.product.id,
          variant_id: i.variant?.id,
          quantity: i.quantity,
        })),
        coupon_code: couponApplied || undefined,
        address_id: user ? (selectedAddress || undefined) : undefined,
        address: !user && guestAddress ? { street: guestAddress.street, city: guestAddress.city, area: guestAddress.area, block: guestAddress.block, building: guestAddress.building, latitude: guestAddress.latitude, longitude: guestAddress.longitude } : undefined,
        notes: notes || undefined,
        phone: trimmedPhone || undefined,
        ...(guestMode ? { guest_email: guestEmail.trim(), guest_name: guestName.trim() } : {}),
      })
      if (result.url) {
        window.location.href = result.url
      } else {
        setPayError(i18n.t('Payment gateway unreachable'))
        setPaying(false)
      }
    } catch (e) {
      // Server stock/intake messages are technical: show them localized.
      const raw = e instanceof Error ? e.message : ''
      if (/insufficient stock|stock conflict/i.test(raw)) {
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

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <Seo title={i18n.t('Checkout')} />
      <h1 className="text-2xl font-semibold font-display mb-6">{i18n.t('Checkout')}</h1>

      <div className="space-y-4 mb-6">
        {items.map((item) => (
          <div key={cartKey(item.product.id, item.variant?.id)} className="flex items-center gap-4 border-b border-border pb-4">
            <div className="w-16 h-16 bg-surface rounded shrink-0 overflow-hidden">
              <ProductImage images={item.product.images} alt={locale === 'ar' ? item.product.name_ar : item.product.name_en} />
            </div>
            <div className="flex-1">
              <p className="font-semibold">{locale === 'ar' ? item.product.name_ar : item.product.name_en}</p>
              {item.variant && (
                <p className="text-xs text-ink-dim">{locale === 'ar' ? item.variant.name_ar : item.variant.name_en}</p>
              )}
              <p className="text-sm text-ink-dim">{i18n.t('Qty')}: {item.quantity}</p>
            </div>
            <p className="font-bold">{formatKWD(itemPrice(item) * item.quantity)}</p>
          </div>
        ))}
      </div>

      <OrderSummary
        subtotal={subtotal}
        discount={discount}
        effectiveFee={effectiveFee}
        feeIsFallback={feeIsFallback}
        feeLoading={feeLoading}
        grandTotal={grandTotal}
        addressSelected={selectedAddress !== null}
      />

      <CouponInput
        coupon={coupon}
        onCouponChange={(v) => { setCoupon(v); setCouponError(''); setCouponApplied('') }}
        onApply={applyCoupon}
        couponError={couponError}
        couponApplied={couponApplied}
      />
      {payError && <p className="text-destructive text-sm mb-4">{payError}</p>}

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
        onSelectAddress={setSelectedAddress}
      />

      <div className="mb-6">
        <h3 className="font-semibold mb-2">{i18n.t('Contact Phone')}</h3>
        <Input
          type="tel"
          value={phone}
          onChange={(e) => { setPhone(e.target.value); setPhoneError('') }}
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

      <div className="hidden md:block">
        <Button
          type="button"
          className="w-full min-h-[48px]"
          onClick={handlePay}
          disabled={paying || loadingAddr}
        >
          {paying ? (i18n.t('Processing...')) : (guestMode && !user ? i18n.t('Continue') : i18n.t('Pay'))} {guestMode && !user ? '' : formatKWD(grandTotal)}
        </Button>
      </div>

      <div className={`md:hidden fixed bottom-0 left-0 right-0 z-40 bg-surface border-t border-border px-4 py-3 ${(paying || loadingAddr) ? 'opacity-60' : ''}`}>
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <span className="text-xs text-ink-dim">{i18n.t('Total')}</span>
            <p className="text-primary font-bold text-lg leading-tight">{formatKWD(grandTotal)}</p>
          </div>
          <Button
            type="button"
            onClick={handlePay}
            disabled={paying || loadingAddr}
            className="min-h-[48px]"
          >
            {paying ? (i18n.t('Processing...')) : (guestMode && !user ? i18n.t('Continue') : i18n.t('Pay'))}
          </Button>
        </div>
      </div>
      <div className="md:hidden h-16" />
    </div>
  )
}
