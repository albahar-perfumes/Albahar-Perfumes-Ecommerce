const paths = {
  expand: 'M15 4h5v5M20 4l-6 6M9 20H4v-5m0 5 6-6',
  star: 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2Z',
  heart: 'M20.5 4.8c-2.4-2.1-6-.9-8.5 1.8C9.5 3.9 5.9 2.7 3.5 4.8-.5 8.5 3.2 14.6 12 21c8.8-6.4 12.5-12.5 8.5-16.2Z',
  bag: 'M5.6 8h12.8l2 11.5A2 2 0 0 1 18.4 22H5.6a2 2 0 0 1-2-2.5L5.6 8ZM8.5 9V5.6a3.5 3.5 0 0 1 7 0V9',
  arrow: 'M3 12h17m-7-7 7 7-7 7', plus: 'M12 4v16M4 12h16', minus: 'M4 12h16',
  remove: 'M3 6h18M9 6V3h6v3M5 6l1.3 14h11.4L19 6M10 10v6m4-6v6',
  truck: 'M2 17h2M8 17h8M20 17h2v-6l-4-4h-4m0 10V4H2v9m1-2h6m-8-3h7M4 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0m12 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  card: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM2 10h20M6 15h3',
  cash: 'M2 5h20v14H2ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0M6 12h.1m11.9 0h.1',
  down: 'm6 9 6 6 6-6', close: 'm5 5 14 14M19 5 5 19',
  open: 'M13 4h7v7M20 4l-9 9M10 5H4v15h15v-6', download: 'M12 3v13m-5-5 5 5 5-5M4 21h16', upload: 'M12 17V4m-5 5 5-5 5 5M4 21h16',
  call: 'M5 3h4l2 5-2.5 2a13 13 0 0 0 5.5 5.5l2-2.5 5 2v4c0 1-1 2-2 2C10 20.5 3.5 14 3 5c0-1 1-2 2-2Z',
  chat: 'M4 20l1.3-4A8.5 8.5 0 1 1 9 19.3Z', lock: 'M6 11h12v9H6ZM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Zm7 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  eyeOff: 'M4 4l16 16M9.9 5.2A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.4 6.6A16.5 16.5 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
  check: 'm4 12 5 5L20 6', search: 'M20.5 20.5 16 16M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z',
}
export function ShopIcon({ name, filled = false }: { name: keyof typeof paths; filled?: boolean }) {
  return <svg aria-hidden="true" focusable="false" className={`g1-icon g1-icon-${name}`} width="21" height="21" viewBox="0 0 24 24"
    fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}
