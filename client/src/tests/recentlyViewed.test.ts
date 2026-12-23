import { beforeEach, expect, it, vi } from 'vitest'
import { recentlyViewed, recordProductView } from '../lib/recentlyViewed'

beforeEach(() => { localStorage.clear() })

it('keeps only the four most recent distinct product IDs in this browser', () => {
  for (const id of [1, 2, 3, 4, 2, 5]) recordProductView(id)
  expect(recentlyViewed()).toEqual([5, 2, 4, 3])
  expect(localStorage.getItem('recently-viewed')).toBe('[5,2,4,3]')
})

it('discards corrupt history and ignores invalid or repeated IDs', () => {
  localStorage.setItem('recently-viewed', '{')
  recordProductView(4)
  expect(recentlyViewed()).toEqual([4])
  localStorage.setItem('recently-viewed', '[1,1,"2",0,-1,1.5,null,3,4,5,6]')
  expect(recentlyViewed()).toEqual([1, 3, 4, 5])
})

it('lets shoppers view products when browser storage is unavailable', () => {
  vi.mocked(localStorage.getItem).mockImplementationOnce(() => { throw new Error('Blocked') })
  vi.mocked(localStorage.setItem).mockImplementationOnce(() => { throw new Error('Full') })
  recordProductView(1)
  expect(recentlyViewed()).toEqual([])
})
