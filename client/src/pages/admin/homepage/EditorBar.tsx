import { useLingui } from '@lingui/react'
import { LocaleToggle } from '../../../components/LocaleToggle'

export function EditorBar({ title }: { title?: string }) {
  const { i18n } = useLingui()
  return <header className="he-bar">
    <div className="he-brand"><img src="/g1/crest.png" width="30" height="40" alt="" />{title ?? i18n.t('Al Bahar Perfumes')}</div>
    <a href="/admin" className="he-back" aria-label={i18n.t('Back to admin')}>
      <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M20 12H4m7-7-7 7 7 7" />
      </svg>
      <span>{i18n.t('Back to admin')}</span>
    </a>
    <LocaleToggle />
  </header>
}
