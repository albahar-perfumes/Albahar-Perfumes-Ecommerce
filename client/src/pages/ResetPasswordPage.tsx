import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Seo } from '../components/Seo'
import { ButtonLink, Field, FormError, SplitPage, SubmitButton } from '../components/shop/ShopPage'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'
import { passwordErrors, passwordProblem } from '../../../server/lib/password'

export function ResetPasswordPage() {
  useLingui()
  const token = useLocation().state?.token || ''
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  // Translated when shown, so the message follows a change of language.
  const [error, setError] = useState<() => string>()
  const fail = (message: () => string) => setError(() => message)
  const [success, setSuccess] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const problem = passwordProblem(password)
    if (problem) return fail(() => i18n.t(passwordErrors[problem]))
    setLoading(true)
    setError(undefined)
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })
      const data = await res.json()
      if (!data.ok) fail(() => i18n.t(data.error || 'Invalid or expired token'))
      else setSuccess(true)
    } catch {
      fail(() => i18n.t('Network error. Please try again.'))
    } finally {
      setLoading(false)
    }
  }

  if (success) {
    return (
      <SplitPage title={<span role="status">{i18n.t('Password Reset')}</span>} intro={i18n.t('You can now log in with your new password.')}>
        <Seo title={i18n.t('Reset Password')} />
        <ButtonLink to="/login">{i18n.t('Log In')}</ButtonLink>
      </SplitPage>
    )
  }

  if (!token) {
    return (
      <SplitPage title={i18n.t('Invalid Link')} intro={i18n.t('Request a new link to reset your password.')}>
        <Seo title={i18n.t('Reset Password')} />
        <ButtonLink to="/forgot-password">{i18n.t('Request a new link')}</ButtonLink>
      </SplitPage>
    )
  }

  return (
    <SplitPage title={i18n.t('Reset Password')} intro={i18n.t('Enter your new password.')}>
      <Seo title={i18n.t('Reset Password')} />
      <form onSubmit={handleSubmit} className="shop-form">
        <Field id="reset-password" label={i18n.t('New Password')} type="password" note={i18n.t('At least 8 characters')}
          value={password} onValue={setPassword} required dir="ltr" autoComplete="new-password" />
        <FormError>{error?.()}</FormError>
        <SubmitButton busy={loading}>{loading ? i18n.t('Resetting...') : i18n.t('Reset Password')}</SubmitButton>
      </form>
    </SplitPage>
  )
}

export default ResetPasswordPage
