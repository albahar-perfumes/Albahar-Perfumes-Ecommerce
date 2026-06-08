import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useLocalStorage } from '../hooks/useLocalStorage'
import type { ReactNode } from 'react'

function wrapper({ children }: { children: ReactNode }) {
  return <>{children}</>
}

describe('useLocalStorage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('returns initial value when nothing is stored', () => {
    const { result } = renderHook(() => useLocalStorage('test-key', 'default'), { wrapper })
    expect(result.current[0]).toBe('default')
  })

  it('persists values to localStorage', () => {
    const { result } = renderHook(() => useLocalStorage('test-key', 'initial'), { wrapper })
    act(() => { result.current[1]('updated') })
    expect(localStorage.getItem('test-key')).toBe(JSON.stringify('updated'))
  })

  it('retrieves previously stored values', () => {
    localStorage.setItem('test-key', JSON.stringify('stored-value'))
    const { result } = renderHook(() => useLocalStorage('test-key', 'default'), { wrapper })
    expect(result.current[0]).toBe('stored-value')
  })

  it('handles objects', () => {
    const { result } = renderHook(() => useLocalStorage<{ count: number }>('obj-key', { count: 0 }), { wrapper })
    act(() => { result.current[1]({ count: 5 }) })
    const stored = JSON.parse(localStorage.getItem('obj-key') || '{}')
    expect(stored.count).toBe(5)
  })

  it('handles corrupt localStorage gracefully', () => {
    localStorage.setItem('test-key', 'not-valid-json{{{')
    const { result } = renderHook(() => useLocalStorage('test-key', 'fallback'), { wrapper })
    expect(result.current[0]).toBe('fallback')
    expect(localStorage.getItem('test-key')).toBe(JSON.stringify('fallback'))
  })
})
