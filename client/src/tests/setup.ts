import { vi } from 'vitest'

const store = new Map<string, string>()

vi.stubGlobal('window', new EventTarget())

vi.stubGlobal('localStorage', {
  getItem: vi.fn((key: string) => store.get(key) ?? null),
  setItem: vi.fn((key: string, value: string) => { store.set(key, value) }),
  removeItem: vi.fn((key: string) => { store.delete(key) }),
  clear: vi.fn(() => { store.clear() }),
  get length() { return store.size },
  key: vi.fn((index: number) => Array.from(store.keys())[index] ?? null),
})
