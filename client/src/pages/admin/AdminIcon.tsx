const paths = {
  today: 'M4 20V10m5.5 10V4M15 20v-7m5 7V8',
  orders: 'M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21ZM9 8h6M9 12h6',
  stock: 'M9 3h6v4l3 4v10H6V11l3-4Zm-3 11h12',
  customers: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9c.6-4 3.7-6 8-6s7.4 2 8 6',
  offers: 'M3 4h8l10 10-7 7L3 11ZM7.5 8.5h.1',
  menu: 'M4 6h16M4 12h16M4 18h16', close: 'M5 5l14 14M19 5 5 19',
  back: 'M20 12H4m7-7-7 7 7 7', go: 'm9 5 7 7-7 7', down: 'm6 9 6 6 6-6', up: 'm6 15 6-6 6 6',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  search: 'M20.5 20.5 16 16M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z',
  call: 'M5 3h4l2 5-2.5 2a13 13 0 0 0 5.5 5.5l2-2.5 5 2v4c0 1-1 2-2 2C10 20.5 3.5 14 3 5c0-1 1-2 2-2Z',
  chat: 'M4 20l1.3-4A8.5 8.5 0 1 1 9 19.3Z',
}
export type AdminIconName = keyof typeof paths

export function AdminIcon({ name, size = 22 }: { name: AdminIconName; size?: number }) {
  return <svg aria-hidden="true" focusable="false" className={`shrink-0${name === 'back' || name === 'go' ? ' rtl:-scale-x-100' : ''}`}
    width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}
