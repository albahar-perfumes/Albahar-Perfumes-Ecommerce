import { useLingui } from '@lingui/react'

export function PageState({ live }: { live: boolean }) {
  const { i18n } = useLingui()
  return <span className="cp-state" data-live={live}>{live ? i18n.t({ id: 'page.published', message: 'Published' }) : i18n.t({ id: 'page.unpublished', message: 'Not published' })}</span>
}
