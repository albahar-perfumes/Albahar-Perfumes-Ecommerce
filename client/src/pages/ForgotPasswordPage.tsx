import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Seo } from '../components/Seo'
import { Input } from '../components/Input'
import { Button } from '../components/Button'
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
      if (!data.ok) setError(data.error || 'Something went wrong')
      else setSent(true)
    } catch {
      setError(i18n.t('Network error. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  if (sent) {
    return (
      <div className="max-w-md mx-auto px-4 py-12 text-center">
        <Seo title={i18n.t('Forgot Password')} />
        <h1 className="text-2xl font-semibold font-display mb-4">{i18n.t('Check Your Email')}</h1>
        <p className="text-ink-muted mb-6">{i18n.t('If an account exists for that email, we have sent a password reset link.')}</p>
        <Link to="/login" className="text-primary hover:underline font-medium">{i18n.t('Back to Login')}</Link>
      </div>
    )
  }

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <Seo title={i18n.t('Forgot Password')} />
      <h1 className="text-2xl font-semibold font-display mb-4 text-center">{i18n.t('Forgot Password')}</h1>
      <p className="text-ink-muted mb-6 text-center">{i18n.t('Enter your email and we will send you a reset link.')}</p>
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input type="email" placeholder={i18n.t('Email')} value={email} onChange={(e) => setEmail(e.target.value)} required />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={loading} className="w-full">{loading ? i18n.t('Sending...') : i18n.t('Send Reset Link')}</Button>
      </form>
      <p className="text-center mt-4">
        <Link to="/login" className="text-sm text-primary hover:underline">{i18n.t('Back to Login')}</Link>
      </p>
    </div>
  )
}
