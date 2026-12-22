import type { AnchorHTMLAttributes } from 'react'
import { Link, useLocation } from 'react-router-dom'

// Shopper tracking is initialized per document. Cross the admin boundary with a full navigation.
export function StoreLink({ to, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  const admin = useLocation().pathname.toLowerCase().startsWith('/admin')
  return admin !== to.startsWith('/admin') ? <a href={to} {...props} /> : <Link to={to} {...props} />
}
