import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Seo } from '../components/Seo'
import { ButtonLink, Field, FormError, SplitPage, SubmitButton } from '../components/shop/ShopPage'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

export function ForgotPasswordPage() {
  useLingui()
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!email.trim()) return
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      })
      const data = await res.json()
      if (!data.ok) setError(i18n.t(data.error || 'Something went wrong'))
      else setSent(true)
    } catch {
      setError(i18n.t('Network error. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  if (sent) {
    return (
      <SplitPage title={<span role="status">{i18n.t('Check Your Email')}</span>}
        intro={i18n.t('If an account exists for that email, we have sent a password reset link.')}>
        <Seo title={i18n.t('Forgot Password')} />
        <ButtonLink to="/login">{i18n.t('Back to Login')}</ButtonLink>
      </SplitPage>
    )
  }

  return (
    <SplitPage title={i18n.t('Forgot Password')} intro={i18n.t('Enter your email to request a reset link.')}>
      <Seo title={i18n.t('Forgot Password')} />
      <form onSubmit={handleSubmit} className="shop-form">
        <Field id="forgot-email" label={i18n.t('Email')} type="email" value={email} onValue={setEmail} required dir="ltr" autoComplete="email" />
        <FormError>{error}</FormError>
        <SubmitButton busy={loading}>{loading ? i18n.t('Sending...') : i18n.t('Send Reset Link')}</SubmitButton>
      </form>
      <p className="shop-switch"><Link to="/login" className="shop-link">{i18n.t('Back to Login')}</Link></p>
    </SplitPage>
  )
}
