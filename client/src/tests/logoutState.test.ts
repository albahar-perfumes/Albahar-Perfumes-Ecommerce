import { expect, it, vi } from 'vitest'
import { latestLogout, logoutUnfinished, setLogoutUnfinished } from '../lib/logoutState'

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

it('knows that a logout reached other tabs unless storage and messages are both refused', () => {
  const refuse = () => { throw new DOMException('Blocked', 'SecurityError') }
  const refuseMessages = () => vi.stubGlobal('BroadcastChannel', class { constructor() { refuse() } })
  refuseMessages()
  expect(setLogoutUnfinished(true)).toBe(true)
  setLogoutUnfinished(false)
  const { setItem, removeItem } = localStorage
  Object.assign(localStorage, { setItem: refuse, removeItem: refuse })
  expect(setLogoutUnfinished(true)).toBe(false)
  vi.stubGlobal('BroadcastChannel', class { postMessage() {} close() {} })
  expect(setLogoutUnfinished(true)).toBe(true)
  setLogoutUnfinished(false)
  Object.assign(localStorage, { setItem, removeItem })
})
