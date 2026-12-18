export type Choice = 'accepted' | 'rejected'
const key = 'cookie-consent:v1'
const deniedInTab = `${key}:denied`
const listeners = new Set<() => void>()

export function readChoice() {
  try { if (sessionStorage.getItem(deniedInTab)) return 'rejected' } catch { /* Tab storage unavailable. */ }
  try {
    const saved = localStorage.getItem(key)
    if (saved === 'accepted' || saved === 'rejected') return saved
  } catch { /* Storage can be unavailable in private browsing. */ }
  return null
}

let choice = readChoice()
export function getConsent() { return choice }

// A grant can change again, but the restrictive CSP lasts for this document.
let blocked = false
export function blockTracking() { blocked = true }
export function canTrack() { return choice === 'accepted' && !blocked }

export function subscribeConsent(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function update(next: Choice | null) {
  if (choice === next) return
  choice = next
  listeners.forEach(listener => listener())
}

export function chooseConsent(next: Choice) {
  try { sessionStorage.removeItem(deniedInTab) } catch { /* Tab storage unavailable. */ }
  try {
    localStorage.setItem(key, next)
  } catch {
    // Don't restore an earlier grant if the browser is out of storage.
    try { localStorage.removeItem(key) } catch { /* The previous value may be read-only. */ }
    if (next === 'rejected') {
      try { sessionStorage.setItem(deniedInTab, '1') } catch { /* Keep this page denied. */ }
    }
  }
  update(next)
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) update(readChoice())
  })
  window.addEventListener('pageshow', event => {
    if (event.persisted) update(readChoice())
  })
}
