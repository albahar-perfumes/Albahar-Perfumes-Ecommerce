/**
 * Runs this while other tabs wait for the same lock. A browser that blocks site data has locks but refuses them, so
 * this then runs without one, as in a browser without locks. An error after the lock was granted never runs it again.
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
  // A caller can abort right after it asks, as it can while it waits for a lock.
  await Promise.resolve()
  options.signal?.throwIfAborted()
  return run(true)
}
