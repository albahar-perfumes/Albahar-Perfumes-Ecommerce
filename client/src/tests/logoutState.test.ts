import { expect, it, vi } from 'vitest'
import { latestLogout, logoutUnfinished, setLogoutUnfinished, unfinishedLogout } from '../lib/logoutState'

it('saves the logout for other tabs even when storage is full', () => {
  localStorage.setItem('user', '{"id":1}')
  const save = vi.mocked(localStorage.setItem).getMockImplementation()!
  vi.mocked(localStorage.setItem).mockImplementation((key, value) => {
    if (localStorage.getItem('user')) throw new DOMException('Full', 'QuotaExceededError')
    save(key, value)
  })
  setLogoutUnfinished(true)
  expect(localStorage.getItem('logout-unfinished')).toBe('1')
  expect(localStorage.getItem('latest-logout')).toBe(latestLogout())
  setLogoutUnfinished(false)
  expect(logoutUnfinished()).toBe(false)
})

it('keeps the token of the login to end until the logout finishes, in memory without room to save it', () => {
  setLogoutUnfinished(true, 'first')
  const first = unfinishedLogout()!
  expect(localStorage.getItem('logout-unfinished')).toBe('first')
  expect([first.token, first.current()]).toEqual(['first', true])
  const save = vi.mocked(localStorage.setItem).getMockImplementation()!
  vi.mocked(localStorage.setItem).mockImplementation((key, value) => {
    if (value === 'second') throw new DOMException('Full', 'QuotaExceededError')
    save(key, value)
  })
  setLogoutUnfinished(true, 'second')
  vi.mocked(localStorage.setItem).mockImplementation(save)
  expect(localStorage.getItem('logout-unfinished')).toBe('1')
  const second = unfinishedLogout()!
  expect([second.token, second.current(), first.current()]).toEqual(['second', true, false])
  // Another tab finishes the logout, but only this tab can end its login.
  localStorage.removeItem('logout-unfinished')
  expect([unfinishedLogout()!.token, second.current()]).toEqual(['second', false])
  expect(second.forget()).toBe(false)
  expect(unfinishedLogout()).toBeNull()
  // A tab that did not log out knows only that there was a logout.
  localStorage.setItem('logout-unfinished', '1')
  expect(unfinishedLogout()!.token).toBeNull()
  setLogoutUnfinished(false)
  expect(unfinishedLogout()).toBeNull()
})

it('keeps every login that this tab alone has to end, and forgets only the one that the server confirmed', () => {
  const save = vi.mocked(localStorage.setItem).getMockImplementation()!
  vi.mocked(localStorage.setItem).mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError') })
  setLogoutUnfinished(true, 'first')
  const first = unfinishedLogout()!
  expect(first.current()).toBe(true)
  // The shopper logs out of a newer login while the first logout is on its way to the server.
  setLogoutUnfinished(true, 'second')
  expect([unfinishedLogout()!.token, first.current(), first.forget()]).toEqual(['first', false, true])
  const second = unfinishedLogout()!
  expect([second.token, second.current()]).toEqual(['second', true])
  setLogoutUnfinished(false)
  expect(logoutUnfinished()).toBe(false)
  vi.mocked(localStorage.setItem).mockImplementation(save)
})

it('knows that a logout reached other tabs unless storage and messages are both refused', () => {
  const { BroadcastChannel } = globalThis
  const refuse = () => { throw new DOMException('Blocked', 'SecurityError') }
  const refuseMessages = () => vi.stubGlobal('BroadcastChannel', class { constructor() { refuse() } })
  refuseMessages()
  expect(setLogoutUnfinished(true)).toBe(true)
  setLogoutUnfinished(false)
  const { setItem, removeItem } = localStorage
  // Full storage: removing the user makes enough room for the markers, or it does not.
  Object.assign(localStorage, { setItem: vi.fn(setItem).mockImplementationOnce(refuse) })
  expect(setLogoutUnfinished(true)).toBe(true)
  setLogoutUnfinished(false)
  Object.assign(localStorage, { setItem: refuse })
  expect(setLogoutUnfinished(true)).toBe(false)
  Object.assign(localStorage, { setItem: refuse, removeItem: refuse })
  expect(setLogoutUnfinished(true)).toBe(false)
  vi.stubGlobal('BroadcastChannel', class { postMessage() {} close() {} })
  expect(setLogoutUnfinished(true)).toBe(true)
  setLogoutUnfinished(false)
  Object.assign(localStorage, { setItem, removeItem })
  vi.stubGlobal('BroadcastChannel', BroadcastChannel)
})
