import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { Seo } from '../components/Seo'
import { Input } from '../components/Input'
import { Button } from '../components/Button'
import { useLingui } from '@lingui/react'
import { ALBAHAR_BRAND } from '../lib/config'
import { ga4 } from '../lib/ga4'
import { i18n } from '@lingui/core'

export function SignupPage() {
  useLingui()
  const { signup } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const rawRedirect = searchParams.get('redirect')
  const redirect = rawRedirect?.startsWith('/') && !rawRedirect.startsWith('//') ? rawRedirect : '/'
  const [form, setForm] = useState({ email: '', password: '', confirmPassword: '', name_ar: '', name_en: '', phone: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    setForm({ ...form, [e.target.name]: e.target.value })
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (form.password !== form.confirmPassword) {
      setError(i18n.t('Passwords do not match'))
      return
    }
    setLoading(true)
    try {
      await signup({ email: form.email, password: form.password, name_ar: form.name_ar, name_en: form.name_en, phone: form.phone, locale: i18n.locale })
      ga4.signUp()
      navigate(redirect)
    } catch (err) {
      setError(err instanceof Error ? err.message : i18n.t('Signup failed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <Seo title={i18n.t('Sign Up')} description={i18n.t('Create an account at {brand}', { brand: ALBAHAR_BRAND })} />
      <h1 className="text-2xl font-semibold font-display mb-6">{i18n.t('Sign Up')}</h1>
      {error && <p className="text-destructive mb-4">{error}</p>}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="signup-name-ar" className="block text-sm font-medium mb-1">{i18n.t('Name (Arabic)')}</label>
          <Input id="signup-name-ar" name="name_ar" value={form.name_ar} onChange={handleChange} required minLength={2} maxLength={200} />
        </div>
        <div>
          <label htmlFor="signup-name-en" className="block text-sm font-medium mb-1">{i18n.t('Name (English)')}</label>
          <Input id="signup-name-en" name="name_en" value={form.name_en} onChange={handleChange} required minLength={2} maxLength={200} />
        </div>
        <div>
          <label htmlFor="signup-email" className="block text-sm font-medium mb-1">{i18n.t('Email')}</label>
          <Input id="signup-email" type="email" name="email" value={form.email} onChange={handleChange} required dir="ltr" autoComplete="email" maxLength={200} />
        </div>
        <div>
          <label htmlFor="signup-phone" className="block text-sm font-medium mb-1">{i18n.t('Phone')}</label>
          <Input id="signup-phone" name="phone" value={form.phone} onChange={handleChange} dir="ltr" autoComplete="tel" />
        </div>
        <div>
          <label htmlFor="signup-password" className="block text-sm font-medium mb-1">{i18n.t('Password')}</label>
          <Input id="signup-password" type="password" name="password" value={form.password} onChange={handleChange} required minLength={8} dir="ltr" autoComplete="new-password" />
        </div>
        <div>
          <label htmlFor="signup-confirm-password" className="block text-sm font-medium mb-1">{i18n.t('Confirm Password')}</label>
          <Input id="signup-confirm-password" type="password" name="confirmPassword" value={form.confirmPassword} onChange={handleChange} required minLength={8} dir="ltr" autoComplete="new-password" />
        </div>
        <Button type="submit" className="w-full" disabled={loading}>
          {i18n.t('Sign Up')}
        </Button>
      </form>
      <p className="text-center mt-4 text-sm text-ink-muted">
        {i18n.t('Already have an account?')}{' '}
        <Link to={redirect !== '/' ? `/login?redirect=${encodeURIComponent(redirect)}` : '/login'} className="text-primary hover:underline">{i18n.t('Login')}</Link>
      </p>
    </div>
  )
}
