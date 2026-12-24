import { useEffect } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../components/Button'
import { refetchScreenFiles, refreshAdmin, useOnline } from '../../lib/adminApp'

/** Takes the place of a screen whose files did not load. */
export function ScreenUnavailable() {
  const { i18n } = useLingui()
  const online = useOnline()
  useEffect(() => { if (online) refetchScreenFiles() }, [online])
  return (
    <div className="max-w-md mx-auto px-4 py-12" role="alert">
      <h1 className="text-2xl font-semibold mb-2">{online ? i18n.t('Could not load this page') : i18n.t('No internet connection')}</h1>
      <p className="text-ink-muted mb-6">{online ? i18n.t('Refresh to load the latest version.') : i18n.t('Reconnect, then refresh the page.')}</p>
      <Button type="button" onClick={refreshAdmin}>{i18n.t('Refresh')}</Button>
    </div>
  )
}
