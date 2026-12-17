import { i18n } from '@lingui/core'
import { Button } from './Button'

export function AdminPagination({ page, pages, setPage }: { page: number; pages: number; setPage: (page: number) => void }) {
  if (pages < 2) return null
  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-4">
      <Button onClick={() => setPage(page - 1)} disabled={page <= 1} variant="outline">{i18n.t('Previous')}</Button>
      <span className="text-sm text-ink-dim">{i18n.t('Page {page} of {total}', { page, total: pages })}</span>
      <Button onClick={() => setPage(page + 1)} disabled={page >= pages} variant="outline">{i18n.t('Next')}</Button>
    </div>
  )
}
