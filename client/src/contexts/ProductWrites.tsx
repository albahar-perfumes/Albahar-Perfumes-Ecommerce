import { createContext, useContext, useState, type ReactNode } from 'react'

type WriteKind = 'product' | 'variant'

function useWriteState() {
  const [pending, setPending] = useState<ReadonlyMap<number, WriteKind>>(() => new Map())
  const [revision, setRevision] = useState(0)

  function start(id: number, kind: WriteKind) {
    setPending(current => new Map(current).set(id, kind))
  }

  function finish(id: number, editorClosed: boolean) {
    // The original editor cannot refresh a list mounted after navigation.
    if (editorClosed) setRevision(current => current + 1)
    setPending(current => {
      const next = new Map(current)
      next.delete(id)
      return next
    })
  }

  return { pending, revision, start, finish }
}

const ProductWrites = createContext<ReturnType<typeof useWriteState> | null>(null)

export function ProductWritesProvider({ children }: { children: ReactNode }) {
  const writes = useWriteState()
  return <ProductWrites.Provider value={writes}>{children}</ProductWrites.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useProductWrites() {
  const writes = useContext(ProductWrites)
  if (!writes) throw new Error('useProductWrites requires ProductWritesProvider')
  return writes
}
