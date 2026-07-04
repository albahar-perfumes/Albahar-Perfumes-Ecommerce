import { describe, it, expect } from 'vitest'
import { formatAddress } from '../lib/formatAddress'

describe('formatAddress', () => {
  it('formats full address with all fields', () => {
    const addr = { street: 'Jaber Al-Mubarak St', city: 'Kuwait City', area: 'Sharq', block: '2', building: 'Silk Tower' }
    const result = formatAddress(addr)
    expect(result).toBe('Jaber Al-Mubarak St, Kuwait City, Sharq, Blk 2, Bldg Silk Tower')
  })

  it('handles minimal address (street + city)', () => {
    const addr = { street: 'Main St', city: 'Salmiya' }
    expect(formatAddress(addr)).toBe('Main St, Salmiya')
  })

  it('handles null fields', () => {
    const addr = { street: 'Street 1', city: 'City', area: null, block: null, building: null }
    expect(formatAddress(addr)).toBe('Street 1, City')
  })

  it('handles undefined fields', () => {
    const addr = { street: 'Street 1' }
    expect(formatAddress(addr)).toBe('Street 1')
  })

  it('handles empty object', () => {
    expect(formatAddress({})).toBe('')
  })

  it('uses custom labels', () => {
    const addr = { block: '5', building: '10' }
    const result = formatAddress(addr, 'قطعة', 'مبنى')
    expect(result).toBe('قطعة 5, مبنى 10')
  })

  it('includes area when present', () => {
    const addr = { area: 'Hawally', street: 'Street 1' }
    expect(formatAddress(addr)).toBe('Street 1, Hawally')
  })
})
