import { useEffect, useState } from 'react'
import { useSearchParams, Link, useNavigate } from 'react-router-dom'
import { useCart } from '../contexts/CartContext'
import { Seo } from '../components/Seo'
import { Button } from '../components/Button'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

export function PaymentReturn() {
  useLingui()
  const [params] = useSearchParams()
  const [countdown, setCountdown] = useState(8)
  const navigate = useNavigate()
  const { clearCart } = useCart()

  const status = params.get('status') || ''
  const orderId = params.get('order_id') || ''

  useEffect(() => {
    if (status === 'success') {
      clearCart()
      const t = setInterval(() => setCountdown((c) => {
        if (c <= 1) { clearInterval(t); navigate('/profile'); return 0 }
        return c - 1
      }), 1000)
      return () => clearInterval(t)
    }
  }, [status, clearCart, navigate])

  if (status === 'success') {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <Seo title={i18n.t('Payment Successful')} />
        <div className="text-6xl mb-4 text-success">✓</div>
        <h1 className="text-2xl font-semibold font-display mb-2">{i18n.t('Payment Successful!')}</h1>
        <p className="text-ink-dim mb-1">
          {i18n.t('Order ID')}: #{orderId}
        </p>
        <p className="text-ink-dim mb-6">
          {i18n.t('Redirecting to orders page in')} {countdown} {i18n.t('seconds')}
        </p>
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
        {i18n.t('Please try again or contact us.')}
      </p>
      <Link to="/checkout">
        <Button type="button">{i18n.t('Back to Checkout')}</Button>
      </Link>
    </div>
  )
}
