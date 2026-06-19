import { Link } from 'react-router-dom'
import { Seo } from '../components/Seo'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

export function ForgotPasswordPage() {
  useLingui()
  return (
    <div className="max-w-md mx-auto px-4 py-12 text-center">
      <Seo title={i18n.t('Forgot Password')} />
      <h1 className="text-2xl font-semibold font-display mb-4">{i18n.t('Forgot Password')}</h1>
      <p className="text-ink-muted mb-6">
        {i18n.t('Password reset is coming soon. Please try again later.')}
      </p>
      <Link to="/login" className="text-primary hover:underline font-medium">
        {i18n.t('Back to Login')}
      </Link>
    </div>
  )
}
