import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { Seo } from '../components/Seo'
import { Input } from '../components/Input'
import { Button } from '../components/Button'
import { useLingui } from '@lingui/react'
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
  const [showPassword, setShowPassword] = useState(false)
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
      setError(err instanceof Error ? err.message : i18n.t('Login failed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <Seo title={i18n.t('Login')} description={i18n.t('Login to your {brand} account', { brand: ALBAHAR_BRAND })} />
      <h1 className="text-2xl font-semibold font-display mb-6">{i18n.t('Login')}</h1>
      {error && <p className="text-destructive mb-4">{error}</p>}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="block text-sm font-medium mb-1">{i18n.t('Email')}</label>
          <Input
            id="login-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            dir="ltr"
          />
        </div>
        <div>
          <label htmlFor="login-password" className="block text-sm font-medium mb-1">{i18n.t('Password')}</label>
          <div className="relative">
            <Input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              dir="ltr"
              className="pr-10 rtl:pl-10 rtl:pr-0"
              autoComplete="current-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute inset-y-0 right-0 rtl:left-0 rtl:right-auto px-3 flex items-center text-sm text-ink-dim hover:text-ink-muted"
              aria-label={showPassword ? (i18n.t('Hide password')) : (i18n.t('Show password'))}
            >
              {showPassword ? (
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88" />
                </svg>
              ) : (
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              )}
            </button>
          </div>
          {!staffPreview && <div className="flex justify-end mt-1">
            <Link to="/forgot-password" className="inline-block py-2 text-xs text-primary hover:underline">
              {i18n.t('Forgot password?')}
            </Link>
          </div>}
        </div>
        <Button type="submit" className="w-full" disabled={loading}>
          {i18n.t('Login')}
        </Button>
      </form>
      {!staffPreview && <p className="text-center mt-4 text-sm text-ink-muted">
        {i18n.t("Don't have an account?")}{' '}
        <Link to={redirect !== '/' ? `/signup?redirect=${encodeURIComponent(redirect)}` : '/signup'} className="text-primary hover:underline">
          {i18n.t('Sign up')}
        </Link>
      </p>}
    </div>
  )
}
