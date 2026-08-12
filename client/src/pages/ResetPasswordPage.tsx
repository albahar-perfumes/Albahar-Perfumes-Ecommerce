import { useState } from 'react'
import { useSearchParams, Link, useNavigate } from 'react-router-dom'
import { Seo } from '../components/Seo'
import { Input } from '../components/Input'
import { Button } from '../components/Button'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

export function ResetPasswordPage() {
  useLingui()
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (password.length < 8) { setError(i18n.t('Password must be at least 8 characters')); return }
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })
      const data = await res.json()
      if (!data.ok) setError(data.error || i18n.t('Invalid or expired token'))
      else setSuccess(true)
    } catch {
      setError(i18n.t('Network error. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  if (success) {
    return (
      <div className="max-w-md mx-auto px-4 py-12 text-center">
        <Seo title={i18n.t('Reset Password')} />
        <h1 className="text-2xl font-semibold font-display mb-4">{i18n.t('Password Reset')}</h1>
        <p className="text-ink-muted mb-6">{i18n.t('Your password has been reset successfully.')}</p>
        <Button onClick={() => navigate('/login')}>{i18n.t('Go to Login')}</Button>
      </div>
    )
  }

  if (!token) {
    return (
      <div className="max-w-md mx-auto px-4 py-12 text-center">
        <Seo title={i18n.t('Reset Password')} />
        <h1 className="text-2xl font-semibold font-display mb-4">{i18n.t('Invalid Link')}</h1>
        <p className="text-ink-muted mb-6">{i18n.t('This password reset link is invalid.')}</p>
        <Link to="/forgot-password" className="text-primary hover:underline">{i18n.t('Request a new link')}</Link>
      </div>
    )
  }

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <Seo title={i18n.t('Reset Password')} />
      <h1 className="text-2xl font-semibold font-display mb-4 text-center">{i18n.t('Reset Password')}</h1>
      <p className="text-ink-muted mb-6 text-center">{i18n.t('Enter your new password.')}</p>
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input type="password" placeholder={i18n.t('New Password')} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={loading} className="w-full">{loading ? i18n.t('Resetting...') : i18n.t('Reset Password')}</Button>
      </form>
    </div>
  )
}

export default ResetPasswordPage
