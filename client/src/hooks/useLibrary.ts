import { useEffect, useState } from 'react'
import { getLibrary, type LibraryBook } from '../lib/api/library'

/** Published books in staff order. Undefined while loading and null when the list could not load. */
export function useLibrary() {
  const [books, setBooks] = useState<LibraryBook[] | null>()
  useEffect(() => {
    const ac = new AbortController()
    getLibrary(ac.signal).then(setBooks, () => { if (!ac.signal.aborted) setBooks(null) })
    return () => ac.abort()
  }, [])
  return books
}
