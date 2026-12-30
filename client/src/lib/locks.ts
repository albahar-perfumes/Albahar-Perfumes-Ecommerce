// Locks held without the browser's help, each with the work in this tab that waits for it.
const queues = new Map<string, (() => void)[]>()

/** Works like a browser lock, but only inside this tab. */
async function withTabLock<T>(name: string, { signal, ifAvailable }: LockOptions, run: (free: boolean) => Promise<T>) {
  // A caller can abort right after it asks, as it can while it waits for a lock.
  await Promise.resolve()
  signal?.throwIfAborted()
  const queue = queues.get(name)
  if (queue && ifAvailable) return run(false)
  if (queue) await new Promise<void>((resolve, reject) => {
    const start = () => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }
    const stop = () => {
      queue.splice(queue.indexOf(start), 1)
      reject(signal?.reason)
    }
    queue.push(start)
    signal?.addEventListener('abort', stop, { once: true })
  })
  else queues.set(name, [])
  try { return await run(true) } finally {
    const next = queues.get(name)?.shift()
    if (next) next()
    else queues.delete(name)
  }
}

/**
 * Runs this while other tabs wait for the same lock. A browser that blocks site data has locks but refuses them, so
 * this then waits only for work in this tab, as in a browser without locks. An error after the lock was granted never
 * runs it again.
 */
export async function withLock<T>(name: string, options: LockOptions, run: (free: boolean) => Promise<T>): Promise<T> {
  let granted = false
  if (navigator.locks) try {
    return await navigator.locks.request(name, options, lock => {
      granted = true
      return run(!!lock)
    })
  } catch (error) {
    if (granted || !(error instanceof DOMException) || error.name !== 'SecurityError') throw error
  }
  return withTabLock(name, options, run)
}
