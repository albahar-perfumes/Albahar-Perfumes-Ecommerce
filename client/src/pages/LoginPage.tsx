import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { Seo } from '../components/Seo'
import { Field, FormError, SplitPage, SubmitButton } from '../components/shop/ShopPage'
import { useLingui } from '@lingui/react'
import { HttpError } from '../lib/api'
import { ALBAHAR_BRAND } from '../lib/config'
import { i18n } from '@lingui/core'

export function LoginPage({ staffPreview = false }: { staffPreview?: boolean }) {
  useLingui()
  const { login } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const rawRedirect = searchParams.get('redirect')
  const redirect = rawRedirect?.startsWith('/') && !rawRedirect.startsWith('//') ? rawRedirect : '/'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!email.includes('@')) { setError(i18n.t('Please enter a valid email address')); return }
    setLoading(true)
    try {
      await login(email, password, staffPreview)
      if (!staffPreview) navigate(redirect)
    } catch (err) {
      if (err instanceof HttpError && err.status === 401) setError(i18n.t('Incorrect email or password.'))
      else setError(err instanceof Error ? i18n.t(err.message) : i18n.t('Login failed'))
    } finally {
      setLoading(false)
    }
  }

  const title = staffPreview ? i18n.t('Login') : i18n.t('Log In')
  return (
    <SplitPage title={title} intro={!staffPreview && i18n.t('Track your orders and use your saved addresses.')}>
      <Seo title={title} description={i18n.t('Login to your {brand} account', { brand: ALBAHAR_BRAND })} />
      <form onSubmit={handleSubmit} className="shop-form">
        <FormError>{error}</FormError>
        <Field id="login-email" label={i18n.t('Email')} type="email" value={email} onValue={setEmail} required dir="ltr" autoComplete="email" />
        <Field id="login-password" label={i18n.t('Password')} type="password" value={password} onValue={setPassword} required dir="ltr" autoComplete="current-password" />
        {!staffPreview && <Link to="/forgot-password" className="shop-link shop-forgot">{i18n.t('Forgot password?')}</Link>}
        <SubmitButton busy={loading}>{title}</SubmitButton>
      </form>
      {!staffPreview && <p className="shop-switch">
        {i18n.t("Don't have an account?")}{' '}
        <Link to={redirect !== '/' ? `/signup?redirect=${encodeURIComponent(redirect)}` : '/signup'} className="shop-link">{i18n.t('Sign Up')}</Link>
      </p>}
    </SplitPage>
  )
}
