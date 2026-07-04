import { describe, it, expect } from 'vitest'
import { parseImages } from '../lib/parseImages'

describe('parseImages', () => {
  it('returns empty array for null', () => {
    expect(parseImages(null)).toEqual([])
  })

  it('returns empty array for undefined', () => {
    expect(parseImages(undefined)).toEqual([])
  })

  it('parses JSON string array', () => {
    const result = parseImages('["img1.webp","img2.webp"]')
    expect(result).toEqual(['img1.webp', 'img2.webp'])
  })

  it('handles empty JSON array', () => {
    expect(parseImages('[]')).toEqual([])
  })

  it('splits comma-separated string', () => {
    const result = parseImages('img1.webp, img2.webp, img3.webp')
    expect(result).toEqual(['img1.webp', 'img2.webp', 'img3.webp'])
  })

  it('handles single image as plain string', () => {
    const result = parseImages('single-image.webp')
    expect(result).toEqual(['single-image.webp'])
  })

  it('removes empty entries from comma split', () => {
    const result = parseImages('img1.webp,,img2.webp,')
    expect(result).toEqual(['img1.webp', 'img2.webp'])
  })

  it('returns the array directly when given an array', () => {
    const input = ['a.webp', 'b.webp']
    expect(parseImages(input)).toEqual(['a.webp', 'b.webp'])
  })

  it('returns empty array for empty string', () => {
    expect(parseImages('')).toEqual([])
  })
})
