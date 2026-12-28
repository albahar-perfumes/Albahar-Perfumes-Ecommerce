import { useEffect, useState } from 'react'
import { getLibrary, type LibraryBook } from '../lib/api/library'

/** Published books in staff order, loaded again for each `key`, so a book unpublished since the last visit shows "Page Not Found".
 * Undefined while loading and null when the list could not load. */
export function useLibrary(key?: string) {
  const [loaded, setLoaded] = useState<{ key?: string; books: LibraryBook[] | null }>()
  useEffect(() => {
    const ac = new AbortController()
    getLibrary(ac.signal).then(books => setLoaded({ key, books }), () => {
      if (!ac.signal.aborted) setLoaded({ key, books: null })
    })
    return () => ac.abort()
  }, [key])
  return loaded && loaded.key === key ? loaded.books : undefined
}
