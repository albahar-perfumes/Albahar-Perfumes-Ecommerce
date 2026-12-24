import { Link } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { useLocale } from '../../contexts/LocaleContext'
import type { Category } from '../../lib/types'
import { ShopIcon } from './ShopIcon'

type Crumb = { name: string; to: string }

export function Breadcrumbs({ categories, category, current, onBack }: {
  categories: Category[]
  category?: Category
  current?: Crumb
  onBack?: () => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const chain: Category[] = []
  // A removed parent or a cycle must not hide the links we can resolve.
  let node = category
  while (node && !chain.includes(node)) {
    chain.unshift(node)
    const parent = node.parent_id
    node = parent ? categories.find(c => c.id === parent) : undefined
  }
  const path: Crumb[] = [
    { name: i18n.t('Home'), to: '/' },
    { name: i18n.t('All products'), to: '/products' },
    ...chain.map(c => ({
      name: (locale === 'ar' ? c.name_ar : c.name_en) || c.name_ar || c.name_en,
      to: `/products?category_slug=${encodeURIComponent(c.slug)}`,
    })),
  ]
  if (current) path.push(current)
  const site = import.meta.env.VITE_SITE_URL || 'https://albaharperfumes.com'
  const data = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: path.map(({ name, to }, i) => ({ '@type': 'ListItem', position: i + 1, name, item: new URL(to, site).href })),
  }
  return <nav className="shop-trail" aria-label={i18n.t('Breadcrumb')}>
    {onBack && <button type="button" aria-label={i18n.t('Back')} onClick={onBack}><ShopIcon name="arrow" /></button>}
    <ol>{path.map(({ name, to }, i) => <li key={to}>
      {i > 0 && <span aria-hidden="true">/</span>}
      {i === path.length - 1 ? <bdi aria-current="page">{name}</bdi> : <Link to={to} tabIndex={0}><bdi>{name}</bdi></Link>}
    </li>)}</ol>
    <script type="application/ld+json">{JSON.stringify(data).replaceAll('<', '\\u003c')}</script>
  </nav>
}
