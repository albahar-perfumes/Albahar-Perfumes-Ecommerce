import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

function KnetBadge() {
  return (
    <svg viewBox="0 0 60 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-6 w-auto rounded" aria-label="KNET" role="img">
      <rect width="60" height="24" rx="4" fill="#1a6b3c" />
      <text x="30" y="16" textAnchor="middle" fill="white" fontFamily="Arial,sans-serif" fontSize="11" fontWeight="700">KNET</text>
    </svg>
  )
}

function VisaBadge() {
  return (
    <svg viewBox="0 0 60 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-6 w-auto rounded" aria-label="Visa" role="img">
      <rect width="60" height="24" rx="4" fill="#1a1f71" />
      <text x="30" y="16" textAnchor="middle" fill="white" fontFamily="Arial,sans-serif" fontSize="12" fontWeight="700" fontStyle="italic">VISA</text>
    </svg>
  )
}

function MastercardBadge() {
  return (
    <svg viewBox="0 0 60 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-6 w-auto rounded" aria-label="Mastercard" role="img">
      <rect width="60" height="24" rx="4" fill="#1a1f71" />
      <circle cx="24" cy="12" r="7" fill="#eb001b" />
      <circle cx="36" cy="12" r="7" fill="#f79e1b" opacity="0.8" />
    </svg>
  )
}

function ApplePayBadge() {
  return (
    <svg viewBox="0 0 60 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-6 w-auto rounded" aria-label="Apple Pay" role="img">
      <rect width="60" height="24" rx="4" fill="#000" />
      <text x="30" y="16" textAnchor="middle" fill="white" fontFamily="Arial,sans-serif" fontSize="9" fontWeight="600">Apple Pay</text>
    </svg>
  )
}

function GooglePayBadge() {
  return (
    <svg viewBox="0 0 60 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-6 w-auto rounded" aria-label="Google Pay" role="img">
      <rect width="60" height="24" rx="4" fill="#fff" stroke="#dadce0" />
      <text x="30" y="16" textAnchor="middle" fill="#3c4043" fontFamily="Arial,sans-serif" fontSize="9" fontWeight="600">Google Pay</text>
    </svg>
  )
}

function SamsungPayBadge() {
  return (
    <svg viewBox="0 0 60 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-6 w-auto rounded" aria-label="Samsung Pay" role="img">
      <rect width="60" height="24" rx="4" fill="#1428a0" />
      <text x="30" y="16" textAnchor="middle" fill="white" fontFamily="Arial,sans-serif" fontSize="8" fontWeight="600">Samsung Pay</text>
    </svg>
  )
}

const BADGES = [
  { Component: KnetBadge, name: 'KNET' },
  { Component: VisaBadge, name: 'Visa' },
  { Component: MastercardBadge, name: 'Mastercard' },
  { Component: ApplePayBadge, name: 'Apple Pay' },
  { Component: GooglePayBadge, name: 'Google Pay' },
  { Component: SamsungPayBadge, name: 'Samsung Pay' },
]

export function PaymentBadges() {
  useLingui()
  return (
    <div className="flex flex-wrap items-center gap-2" role="list" aria-label={i18n.t('Accepted payment methods')}>
      {BADGES.map(({ Component, name }) => (
        <div key={name} role="listitem">
          <Component />
        </div>
      ))}
    </div>
  )
}
