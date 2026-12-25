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
