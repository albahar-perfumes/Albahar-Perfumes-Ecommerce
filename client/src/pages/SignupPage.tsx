import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { Seo } from '../components/Seo'
import { Field, FormError, SplitPage, SubmitButton } from '../components/shop/ShopPage'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { ga4 } from '../lib/ga4'
import { i18n } from '@lingui/core'
import { passwordErrors, passwordProblem } from '../../../server/lib/password'

export function SignupPage() {
  useLingui()
  const { signup } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const rawRedirect = searchParams.get('redirect')
  const redirect = rawRedirect?.startsWith('/') && !rawRedirect.startsWith('//') ? rawRedirect : '/'
  const [form, setForm] = useState({ email: '', password: '', confirmPassword: '', name_ar: '', name_en: '', phone: '' })
  // Translated when shown, so the message follows a change of language.
  const [error, setError] = useState<() => string>()
  const fail = (message: () => string) => setError(() => message)
  const [loading, setLoading] = useState(false)

  const field = (name: keyof typeof form) => ({
    id: `signup-${name}`, name, value: form[name], onValue: (value: string) => setForm(form => ({ ...form, [name]: value })),
  })

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(undefined)
    if (form.password !== form.confirmPassword) {
      fail(() => i18n.t('Passwords do not match'))
      return
    }
    const problem = passwordProblem(form.password)
    if (problem) return fail(() => i18n.t(passwordErrors[problem]))
    setLoading(true)
    try {
      await signup({ email: form.email, password: form.password, name_ar: form.name_ar, name_en: form.name_en, phone: form.phone, locale: i18n.locale })
      ga4.signUp()
      navigate(redirect)
    } catch (err) {
      if (err instanceof Error && err.message === 'Invalid phone number') return fail(() => i18n.t('Invalid phone number'))
      fail(() => err instanceof Error ? i18n.t(err.message) : i18n.t('Signup failed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <SplitPage title={i18n.t('Sign Up')} intro={i18n.t('Save your addresses and track your orders.')}>
      <Seo title={i18n.t('Sign Up')} description={i18n.t('Create an account at {brand}', { brand: ALBAHAR_BRAND })} />
      <form onSubmit={handleSubmit} className="shop-form">
        <Field {...field('name_ar')} label={i18n.t('Name (Arabic)')} half required minLength={2} maxLength={100} />
        <Field {...field('name_en')} label={i18n.t('Name (English)')} half required minLength={2} maxLength={100} />
        <Field {...field('email')} label={i18n.t('Email')} type="email" required dir="ltr" autoComplete="email" maxLength={200} />
        <Field {...field('phone')} label={i18n.t('Phone')} type="tel" note={i18n.t('Optional')} dir="ltr" autoComplete="tel" />
        <Field {...field('password')} label={i18n.t('Password')} type="password" note={i18n.t('At least 8 characters')} half required dir="ltr" autoComplete="new-password" />
        <Field {...field('confirmPassword')} label={i18n.t('Confirm Password')} type="password" half required dir="ltr" autoComplete="new-password" />
        <FormError>{error?.()}</FormError>
        <SubmitButton busy={loading}>{i18n.t('Sign Up')}</SubmitButton>
      </form>
      <p className="shop-switch">
        {i18n.t('Already have an account?')}{' '}
        <Link to={redirect !== '/' ? `/login?redirect=${encodeURIComponent(redirect)}` : '/login'} className="shop-link">{i18n.t('Log In')}</Link>
      </p>
    </SplitPage>
  )
}
