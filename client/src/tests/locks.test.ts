import { afterEach, expect, it, vi } from 'vitest'
import { withLock } from '../lib/locks'

afterEach(() => { vi.unstubAllGlobals() })

type Granted = (lock: object | null) => Promise<unknown>
const locks = (request: (name: string, options: LockOptions, run: Granted) => Promise<unknown>) =>
  vi.stubGlobal('navigator', { locks: { request } })
const refused = () => new DOMException('The request was denied.', 'SecurityError')

it('runs once without a lock when the browser refuses it or has none', async () => {
  for (const setUp of [() => locks(() => Promise.reject(refused())), () => locks(() => { throw refused() }), () => vi.stubGlobal('navigator', {})]) {
    setUp()
    const run = vi.fn((free: boolean) => Promise.resolve(free))
    expect(await withLock('session', {}, run)).toBe(true)
    expect(run).toHaveBeenCalledTimes(1)
  }
})

it('never runs again when the work fails or is aborted after the lock was granted', async () => {
  locks((_name, _options, run) => run({}))
  // A SecurityError from the work itself looks like a refused lock.
  for (const error of [new Error('Invalid email or password'), new DOMException('Aborted', 'AbortError'), refused()]) {
    const run = vi.fn(() => Promise.reject(error))
    await expect(withLock('session', {}, run)).rejects.toBe(error)
    expect(run).toHaveBeenCalledTimes(1)
  }
})

it('does not run when the wait for the lock is aborted or fails for another reason', async () => {
  for (const name of ['AbortError', 'TimeoutError', 'InvalidStateError']) {
    const error = new DOMException('Stopped', name)
    locks(() => Promise.reject(error))
    const run = vi.fn(() => Promise.resolve())
    await expect(withLock('session', {}, run)).rejects.toBe(error)
    expect(run).not.toHaveBeenCalled()
  }
})

it('does not run without a lock once the caller has aborted', async () => {
  for (const setUp of [() => locks(() => Promise.reject(refused())), () => vi.stubGlobal('navigator', {})]) {
    setUp()
    const stopped = new AbortController(), run = vi.fn(() => Promise.resolve())
    const result = withLock('session', { signal: stopped.signal }, run)
    stopped.abort()
    await expect(result).rejects.toBe(stopped.signal.reason)
    expect(run).not.toHaveBeenCalled()
  }
})

it('runs work for the same lock one at a time in this tab when the browser gives none', async () => {
  locks(() => Promise.reject(refused()))
  let fail!: () => void
  const failed = new Promise<void>((_resolve, reject) => { fail = () => reject(new Error('Offline')) }), order: string[] = []
  const add = (name: string, options: LockOptions = {}) => withLock('session', options, async () => { order.push(name) })
  const holder = withLock('session', {}, async () => { order.push('first'); await failed })
  const stopped = new AbortController(), left = add('stopped', { signal: stopped.signal }), last = add('last')
  await vi.waitFor(() => expect(order).toEqual(['first']))
  expect(await withLock('session', { ifAvailable: true }, free => Promise.resolve(free))).toBe(false)
  expect(await withLock('other', { ifAvailable: true }, free => Promise.resolve(free))).toBe(true)
  stopped.abort()
  await expect(left).rejects.toBe(stopped.signal.reason)
  expect(order).toEqual(['first'])
  fail()
  await expect(holder).rejects.toThrow('Offline')
  await last
  expect(order).toEqual(['first', 'last'])
  expect(await withLock('session', { ifAvailable: true }, free => Promise.resolve(free))).toBe(true)
})

it('reports a lock that another tab holds', async () => {
  locks((_name, _options, run) => run(null))
  expect(await withLock('cash:1', { ifAvailable: true }, free => Promise.resolve(free))).toBe(false)
})
