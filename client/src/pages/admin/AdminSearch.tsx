import { useEffect, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { Input } from '../../components/Input'
import { AdminIcon } from './AdminIcon'

/** Searches when staff pause. The screen keeps the search, so it is still there when they come back from a result. */
export function AdminSearch({ label, q, onSearch }: { label: string; q: string; onSearch: (text: string) => void }) {
  const { key } = useLocation()
  const [text, setText] = useState(q)
  const [seen, setSeen] = useState(key)
  const [sent, setSent] = useState(q)
  const replaced = useNavigationType() === 'REPLACE'
  // Selecting the tab again clears the search. A screen can replace its address after a search, and that change can arrive after newer typing.
  if (key !== seen) {
    setSeen(key)
    if (!replaced) {
      setSent(q)
      setText(q)
    }
  }
  useEffect(() => {
    const next = text.trim()
    if (next === sent) return
    const timer = setTimeout(() => {
      setSent(next)
      onSearch(next)
    }, 300)
    return () => clearTimeout(timer)
  }, [text, sent, onSearch])
  return <div className="relative max-w-xl">
    <span className="absolute inset-y-0 start-3.5 grid place-items-center text-ink-muted pointer-events-none"><AdminIcon name="search" size={20} /></span>
    <Input type="search" maxLength={200} aria-label={label} placeholder={label} className="ps-11 text-base" value={text} onChange={e => setText(e.target.value)} />
  </div>
}
