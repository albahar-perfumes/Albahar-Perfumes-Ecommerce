import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { Seo } from '../../components/Seo'
import { AdminIcon } from './AdminIcon'

const backClass = 'grid place-items-center size-11 -ms-3 shrink-0 cursor-pointer'

/**
 * The page title. A screen opened from a list also gets a way back to it.
 * The browser history keeps `tabTitle` after logout, so it must not name a customer.
 */
export function AdminHeading({ title, tabTitle = title, back, children }: {
  title: string; tabTitle?: string; back?: string | (() => void); children?: ReactNode
}) {
  const { i18n } = useLingui()
  const icon = <AdminIcon name="back" />
  return <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-4">
    <Seo title={tabTitle} />
    <div className="flex items-center min-w-0 min-h-11">
      {typeof back === 'string' ? <Link to={back} aria-label={i18n.t('Back')} className={backClass}>{icon}</Link>
        : back && <button type="button" onClick={back} aria-label={i18n.t('Back')} className={backClass}>{icon}</button>}
      <h1>{title}</h1>
    </div>
    {children}
  </div>
}
