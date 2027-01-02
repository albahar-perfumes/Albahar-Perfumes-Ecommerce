import { useState, useCallback, useEffect } from 'react'
import { i18n } from '@lingui/core'
import { HttpError } from '../lib/api/core'

export function useAdminFetch<T>(
  fetchFn: (signal: AbortSignal) => Promise<T>,
  deps: unknown[] = [],
  errorMsg?: string,
) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshFailed, setRefreshFailed] = useState(false)
  // eslint-disable-next-line react-hooks/use-memo, react-hooks/exhaustive-deps
  const request = useCallback(fetchFn, deps)
  // Only a background read of the same page may retain the current controls.
  const [revision, setRevision] = useState<{ background?: typeof request }>({})
  const reload = useCallback(() => { setError(''); setLoading(true); setRevision({}) }, [])
  const refresh = useCallback(() => setRevision({ background: request }), [request])

  useEffect(() => {
    const ac = new AbortController()
    const { signal } = ac
    request(signal)
      .then((result) => {
        if (!signal.aborted) { setData(result); setError(''); setRefreshFailed(false) }
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        if (!signal.aborted) {
          if (revision.background === request && (!(e instanceof HttpError) || e.status >= 500)) {
            setRefreshFailed(true)
            return
          }
          setError(e instanceof Error ? e.message : (errorMsg || i18n.t('Failed to load data')))
        }
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false)
      })
    return () => ac.abort()
  }, [request, revision, errorMsg])

  return { data, loading, error, reload, refresh, refreshFailed }
}

interface AdminPage<T> {
  data: T[]
  total: number
  limit?: number
}

export function useAdminPage<P extends AdminPage<unknown>>(fetchPage: (page: number, signal: AbortSignal) => Promise<P>, errorMsg: string, filter = '', initialPage = 1) {
  const [page, setPage] = useState(initialPage)
  const result = useAdminFetch(async signal => {
    const response = await fetchPage(page, signal)
    const pages = Math.max(1, Math.ceil(response.total / (response.limit ?? 50)))
    if (!signal.aborted && page > pages) setPage(pages)
    return { ...response, pages, page, filter }
  }, [page, filter], errorMsg)
  const current = result.data?.filter === filter && result.data.page === page ? result.data : null
  return {
    ...result, response: current, data: (current?.data ?? []) as P['data'], loading: result.loading || (!current && !result.error),
    pagination: { page, pages: current?.pages ?? 1, setPage },
  }
}
