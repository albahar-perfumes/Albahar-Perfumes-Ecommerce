import type { ReactNode } from 'react'

const shapes = {
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  search: <><circle cx="10.7" cy="10.7" r="8.8" /><path d="m17.2 17.2 4.5 4.5" /></>,
  bag: <><path d="M5 8.2h14l1.7 10.9a2.3 2.3 0 0 1-2.3 2.6H5.6a2.3 2.3 0 0 1-2.3-2.6L5 8.2Z" /><path d="M8.6 10V5.8a3.4 3.4 0 0 1 6.8 0V10" /></>,
  heart: <path d="M12 20.6S2.1 14.2 2.1 8.6a5.3 5.3 0 0 1 9.9-2.5 5.3 5.3 0 0 1 9.9 2.5c0 5.6-9.9 12-9.9 12Z" />,
  calculator: <><rect x="4" y="2.3" width="16" height="19.4" rx="2" /><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 17h.01M12 17h.01M16 17h.01" /></>,
  close: <path d="m5 5 14 14M19 5 5 19" />,
  arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
  up: <path d="M12 21V3m-7 7 7-7 7 7" />,
  down: <path d="m6 9 6 6 6-6" />,
} satisfies Record<string, ReactNode>

export function StoreIcon({ name }: { name: keyof typeof shapes }) {
  return <svg className={`store-icon store-icon-${name}`} width="23" height="23" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
    focusable="false" aria-hidden="true">{shapes[name]}</svg>
}
