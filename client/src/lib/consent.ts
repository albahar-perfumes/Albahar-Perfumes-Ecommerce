export type Choice = 'accepted' | 'rejected'
const key = 'cookie-consent:v1'
const deniedInTab = `${key}:denied`
const listeners = new Set<() => void>()

function savedChoice() {
  try { if (sessionStorage.getItem(deniedInTab)) return 'rejected' } catch { /* Tab storage unavailable. */ }
  try { return localStorage.getItem(key) } catch { return null }
}

export function savedGrant(saved = savedChoice()) {
  // Keep previously stored grants readable. Each new grant has its own ID.
  return saved === 'accepted' || saved?.startsWith('accepted:') ? saved : null
}

function readChoice(): Choice | null {
  const saved = savedChoice()
  if (saved === 'rejected') return saved
  return savedGrant(saved) ? 'accepted' : null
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
    if (next === 'rejected') localStorage.setItem(key, next)
    else if (!savedGrant()) localStorage.setItem(key, `accepted:${crypto.getRandomValues(new Uint32Array(4)).join('-')}`)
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
