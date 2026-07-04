import { describe, it, expect, beforeEach } from 'vitest'
import { HttpError, getTokenFromStorage } from '../lib/api/core'

describe('HttpError', () => {
  it('creates error with status and message', () => {
    const err = new HttpError(404, 'Not found')
    expect(err.status).toBe(404)
    expect(err.message).toBe('Not found')
    expect(err.name).toBe('HttpError')
  })

  it('creates error with zero status', () => {
    const err = new HttpError(0, 'Network error')
    expect(err.status).toBe(0)
  })
})

describe('getTokenFromStorage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('returns null when nothing stored', () => {
    expect(getTokenFromStorage()).toBeNull()
  })

  it('returns null when stored value is "null"', () => {
    localStorage.setItem('token', 'null')
    expect(getTokenFromStorage()).toBeNull()
  })

  it('returns null when stored value is empty string JSON', () => {
    localStorage.setItem('token', '""')
    expect(getTokenFromStorage()).toBeNull()
  })

  it('returns parsed token string', () => {
    const token = 'valid-token-123'
    localStorage.setItem('token', JSON.stringify(token))
    expect(getTokenFromStorage()).toBe(token)
  })

  it('handles raw string storage (no JSON wrapper)', () => {
    localStorage.setItem('token', 'raw-string-token')
    expect(getTokenFromStorage()).toBe('raw-string-token')
  })

  it('clears corrupted token longer than MAX_TOKEN_BYTES', () => {
    const longToken = 'x'.repeat(2049)
    localStorage.setItem('token', JSON.stringify(longToken))
    const result = getTokenFromStorage()
    expect(result).toBeNull()
    expect(localStorage.getItem('token')).toBeNull()
  })

  it('allows token at max length', () => {
    const maxToken = 'x'.repeat(2048)
    localStorage.setItem('token', JSON.stringify(maxToken))
    expect(getTokenFromStorage()).toBe(maxToken)
  })

  it('returns null for non-string parsed value', () => {
    localStorage.setItem('token', JSON.stringify(12345))
    expect(getTokenFromStorage()).toBeNull()
  })

  it('removes non-string parsed value from storage', () => {
    localStorage.setItem('token', JSON.stringify(12345))
    getTokenFromStorage()
    expect(localStorage.getItem('token')).toBeNull()
  })

  it('handles JSON parse error of stored value', () => {
    localStorage.setItem('token', '{invalid json')
    expect(getTokenFromStorage()).not.toBeNull()
  })
})
