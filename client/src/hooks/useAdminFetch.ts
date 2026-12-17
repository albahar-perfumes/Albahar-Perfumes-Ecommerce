import { useState, useCallback, useEffect } from 'react'
import { i18n } from '@lingui/core'

export function useAdminFetch<T>(
  fetchFn: (signal: AbortSignal) => Promise<T>,
  deps: unknown[] = [],
  errorMsg?: string,
) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const reload = useCallback(() => { setError(''); setLoading(true); setRevision(n => n + 1) }, [])
  // Refresh history without removing the focused order controls during the read.
  const refresh = useCallback(() => setRevision(n => n + 1), [])
  // eslint-disable-next-line react-hooks/use-memo, react-hooks/exhaustive-deps
  const request = useCallback(fetchFn, deps)

  useEffect(() => {
    const ac = new AbortController()
    const { signal } = ac
    request(signal)
      .then((result) => {
        if (!signal.aborted) { setData(result); setError('') }
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        if (!signal.aborted) {
          setError(e instanceof Error ? e.message : (errorMsg || i18n.t('Failed to load data')))
        }
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false)
      })
    return () => ac.abort()
  }, [request, revision, errorMsg])

  return { data, loading, error, reload, refresh }
}

interface AdminPage<T> {
  data: T[]
  total: number
  limit?: number
}

export function useAdminPage<T>(fetchPage: (page: number, signal: AbortSignal) => Promise<AdminPage<T>>, errorMsg: string, filter = '') {
  const [page, setPage] = useState(1)
  const result = useAdminFetch(async signal => {
    const response = await fetchPage(page, signal)
    const pages = Math.max(1, Math.ceil(response.total / (response.limit ?? 50)))
    if (!signal.aborted && page > pages) setPage(pages)
    return { ...response, pages, page, filter }
  }, [page, filter], errorMsg)
  const current = result.data?.filter === filter && result.data.page === page ? result.data : null
  return {
    ...result, data: current?.data ?? [], loading: result.loading || (!current && !result.error),
    pagination: { page, pages: current?.pages ?? 1, setPage },
  }
}
