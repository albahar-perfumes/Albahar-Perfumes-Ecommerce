import { useState, useCallback, useEffect, useRef } from 'react'
import { i18n } from '@lingui/core'

export function useAdminFetch<T>(
  fetchFn: () => Promise<T>,
  deps: unknown[] = [],
  errorMsg?: string,
) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const abortedRef = useRef(false)

  const load = useCallback(() => {
    abortedRef.current = false
    setLoading(true)
    setError('')
    fetchFn()
      .then((result) => {
        if (!abortedRef.current) setData(result)
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        if (!abortedRef.current) {
          setError(e instanceof Error ? e.message : (errorMsg || i18n.t('Failed to load data')))
        }
      })
      .finally(() => {
        if (!abortedRef.current) setLoading(false)
      })
  // eslint-disable-next-line react-hooks/use-memo, react-hooks/exhaustive-deps
  }, deps)

  useEffect(() => {
    load()
    return () => { abortedRef.current = true }
  }, [load])

  return { data, loading, error, reload: load }
}
