type Choice = 'accepted' | 'rejected'
const key = 'cookie-consent:v1'
const listeners = new Set<() => void>()

function readChoice() {
  try {
    const saved = localStorage.getItem(key)
    if (saved === 'accepted' || saved === 'rejected') return saved
  } catch { /* Storage can be unavailable in private browsing. */ }
  return null
}

let choice = readChoice()
export function getConsent() { return choice }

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
  try {
    localStorage.setItem(key, next)
  } catch {
    // Don't restore an earlier grant if the browser is out of storage.
    try { localStorage.removeItem(key) } catch { /* Use this page's choice only. */ }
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
