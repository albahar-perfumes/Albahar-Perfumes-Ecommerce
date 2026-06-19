import { useState, useEffect } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useCart } from '../contexts/CartContext'
import { useAuth } from '../contexts/AuthContext'
import { useLocale } from '../contexts/LocaleContext'
import { useLingui } from '@lingui/react'
import { itemPrice, formatKWD, cartKey } from '../lib/pricing'
import { DELIVERY_FEE as FALLBACK_DELIVERY_FEE } from '../lib/config'
import { validateCoupon, initiatePayment, getMyAddresses, createAddress, estimateDeliveryFee } from '../lib/api'
import { ProductImage } from '../components/ProductImage'
import { Input, Textarea } from '../components/Input'
import { Seo } from '../components/Seo'
import { Button } from '../components/Button'
import type { Address } from '../lib/types'
import { i18n } from '@lingui/core'

export function CheckoutPage() {
  useLingui()
  const { locale } = useLocale()
  const { user } = useAuth()
  const navigate = useNavigate()
  const { items } = useCart()
  const [coupon, setCoupon] = useState('')
  const [discount, setDiscount] = useState(0)
  const [couponError, setCouponError] = useState('')
  const [couponApplied, setCouponApplied] = useState('')
  const [paying, setPaying] = useState(false)
  const [payError, setPayError] = useState('')
  const [addresses, setAddresses] = useState<Address[]>([])
  const [selectedAddress, setSelectedAddress] = useState<number | ''>('')
  const [notes, setNotes] = useState('')
  const [loadingAddr, setLoadingAddr] = useState(false)
  const [showAddrForm, setShowAddrForm] = useState(false)
  const [addrForm, setAddrForm] = useState({ label: '', street: '', city: '', area: '', block: '', building: '' })
  const [addrError, setAddrError] = useState('')
  const [savingAddr, setSavingAddr] = useState(false)
  const [phone, setPhone] = useState(user?.phone || '')
  const [phoneError, setPhoneError] = useState('')
  const [deliveryFee, setDeliveryFee] = useState<number | null>(null)
  const [feeLoading, setFeeLoading] = useState(false)
  const [feeIsFallback, setFeeIsFallback] = useState(false)

  useEffect(() => {
    if (!user) return
    
    setLoadingAddr(true)
    getMyAddresses().then((a) => { setAddresses(a); if (a.length > 0) setSelectedAddress(a[0].id) }).catch((e) => {
      if (e?.name === 'AbortError') return
      console.error(e)
    }).finally(() => setLoadingAddr(false))
  }, [user])

  useEffect(() => {
    if (!selectedAddress) {
      setDeliveryFee(null)
      setFeeIsFallback(false)
      setFeeLoading(false)
      return
    }
    setFeeLoading(true)
    const timer = setTimeout(async () => {
      try {
        const result = await estimateDeliveryFee(selectedAddress)
        setDeliveryFee(result.fee)
        setFeeIsFallback(result.is_fallback)
      } catch {
        setDeliveryFee(null)
        setFeeIsFallback(false)
      }
      setFeeLoading(false)
    }, 500)
    return () => clearTimeout(timer)
  }, [selectedAddress])

  const subtotal = items.reduce((sum, item) => sum + itemPrice(item) * item.quantity, 0)
  const effectiveFee = deliveryFee ?? FALLBACK_DELIVERY_FEE
  const grandTotal = Math.max(0, subtotal - discount) + effectiveFee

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
    if (!addrForm.street || !addrForm.city || !addrForm.area || !addrForm.block) {
      setAddrError(i18n.t('Street, city, area and block are required'))
      return
    }
    setSavingAddr(true)
    setAddrError('')
    try {
      const addr = await createAddress(addrForm)
      setAddresses([...addresses, addr])
      setSelectedAddress(addr.id)
      setShowAddrForm(false)
      setAddrForm({ label: '', street: '', city: '', area: '', block: '', building: '' })
    } catch (e) {
      setAddrError(e instanceof Error ? e.message : i18n.t('Save failed'))
    } finally {
      setSavingAddr(false)
    }
  }

  async function handlePay() {
    if (!user) {
      navigate('/login?redirect=/checkout')
      return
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
        address_id: selectedAddress || undefined,
        notes: notes || undefined,
        phone: trimmedPhone || undefined,
      })
      if (result.url) {
        window.location.href = result.url
      } else {
        setPayError(i18n.t('Payment gateway unreachable'))
        setPaying(false)
      }
    } catch (e) {
      setPayError(e instanceof Error ? e.message : i18n.t('Payment failed'))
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

      <div className="space-y-2 mb-6">
        <div className="flex justify-between">
          <span>{i18n.t('Subtotal')}</span>
          <span>{formatKWD(subtotal)}</span>
        </div>
        {discount > 0 && (
          <div className="flex justify-between text-success">
            <span>{i18n.t('Discount')}</span>
            <span>-{formatKWD(discount)}</span>
          </div>
        )}
        <div className="flex justify-between">
          <span>{i18n.t('Delivery')}</span>
          <span>{feeLoading ? <span className="text-ink-dim">{i18n.t('Calculating...')}</span> : <>{formatKWD(effectiveFee)}{feeIsFallback && <span className="text-xs text-ink-dim ml-1">({i18n.t('estimated')})</span>}</>}</span>
        </div>
            <div className="flex justify-between font-bold text-lg border-t border-border pt-2">
          <span>{i18n.t('Total')}</span>
          <span>{formatKWD(grandTotal)}</span>
        </div>
      </div>

      <div className="flex gap-2 mb-6">
        <Input
          type="text"
          value={coupon}
          onChange={(e) => { setCoupon(e.target.value); setCouponError(''); setCouponApplied('') }}
          placeholder={i18n.t('Discount code')}
        />
        <Button
          type="button"
          variant="secondary"
          onClick={applyCoupon}
        >
          {i18n.t('Apply')}
        </Button>
      </div>
      {couponApplied && <p className="text-success text-sm mb-4">{i18n.t('Coupon applied')}: {couponApplied}</p>}
      {couponError && <p className="text-destructive text-sm mb-4">{couponError}</p>}
      {payError && <p className="text-destructive text-sm mb-4">{payError}</p>}

      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-semibold">{i18n.t('Delivery Address')}</h3>
          <Button type="button" variant="ghost" onClick={() => { setShowAddrForm(!showAddrForm); setAddrError('') }}>
            {showAddrForm ? i18n.t('Cancel') : i18n.t('Add Address')}
          </Button>
        </div>

        {showAddrForm && (
          <div className="p-4 mb-3 border border-border rounded-md space-y-3">
            <Input type="text" placeholder={i18n.t('Label (e.g. Home)')} value={addrForm.label} onChange={(e) => setAddrForm({ ...addrForm, label: e.target.value })} autoComplete="off" />
            <Input type="text" placeholder={i18n.t('Street *')} value={addrForm.street} onChange={(e) => setAddrForm({ ...addrForm, street: e.target.value })} autoComplete="street-address" />
            <Input type="text" placeholder={i18n.t('City *')} value={addrForm.city} onChange={(e) => setAddrForm({ ...addrForm, city: e.target.value })} autoComplete="address-level2" />
            <Input type="text" placeholder={i18n.t('Area *')} value={addrForm.area} onChange={(e) => setAddrForm({ ...addrForm, area: e.target.value })} autoComplete="address-level3" />
            <Input type="text" placeholder={i18n.t('Block *')} value={addrForm.block} onChange={(e) => setAddrForm({ ...addrForm, block: e.target.value })} autoComplete="on" />
            <Input type="text" placeholder={i18n.t('Building')} value={addrForm.building} onChange={(e) => setAddrForm({ ...addrForm, building: e.target.value })} autoComplete="on" />
            {addrError && <p className="text-destructive text-sm">{addrError}</p>}
            <Button type="button" onClick={saveAddress} disabled={savingAddr}>{i18n.t('Save Address')}</Button>
          </div>
        )}

        {!loadingAddr && addresses.length > 0 ? (
          <div className="space-y-2">
            {addresses.map((a) => (
              <label key={a.id} className="flex items-start gap-3 p-3 border border-border rounded-md cursor-pointer hover:bg-surface transition-colors">
                <input type="radio" name="address" checked={selectedAddress === a.id} onChange={() => setSelectedAddress(a.id)} className="mt-1" />
                <div className="text-sm">
                  <p className="font-medium">{a.label || (i18n.t('Address'))}</p>
                  <p className="text-ink-dim">{a.street}, {a.city}{a.area ? `, ${a.area}` : ''}{a.block ? `, ${i18n.t('Blk')} ${a.block}` : ''}{a.building ? `, ${i18n.t('Bldg')} ${a.building}` : ''}</p>
                </div>
              </label>
            ))}
          </div>
        ) : !loadingAddr ? (
          <p className="text-sm text-ink-dim">{i18n.t('No saved addresses. Add one using the button above.')}</p>
        ) : null}
      </div>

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

      <Button
        type="button"
        className="w-full"
        onClick={handlePay}
        disabled={paying || loadingAddr}
      >
        {paying ? (i18n.t('Processing...')) : (i18n.t('Pay'))} {formatKWD(grandTotal)}
      </Button>
    </div>
  )
}
