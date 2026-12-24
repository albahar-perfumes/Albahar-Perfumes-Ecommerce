import { useLingui } from '@lingui/react'
import { useLocale } from '../../../contexts/LocaleContext'
import { photos } from '../../../components/useShopDepartments'
import type { MenuLink, MenuTree } from '../../../../../server/lib/menu'

const paths = {
  tree: 'M5 3v15h5M5 8h5M11 6h9v4h-9zm0 10h9v4h-9z', edit: 'M4 16 16 4l4 4L8 20H4zm10-10 4 4',
  folder: 'M3 6h7l2 2h9v11H3z', link: 'm10 14 4-4m-5 5-1 1a3.5 3.5 0 1 1-5-5l4-4a3.5 3.5 0 0 1 5 0m0 10a3.5 3.5 0 0 0 5 0l4-4a3.5 3.5 0 0 0-5-5l-1 1',
  plus: 'M12 5v14M5 12h14', remove: 'M4 6h16m-12 0V3h8v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  up: 'm6 15 6-6 6 6', down: 'm6 9 6 6 6-6', next: 'm9 5 7 7-7 7', close: 'm5 5 14 14M19 5 5 19',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  save: 'M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6', check: 'm4 12 5 5L20 6', issue: 'm12 3 10 17H2zM12 9v4m0 2v1',
  star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z',
  lock: 'M5 10h14v10H5zm3 0V7a4 4 0 0 1 8 0v3', back: 'M20 12H4m7-7-7 7 7 7',
  header: 'M3 4h18v16H3zM3 9h18', mega: 'M3 4h18v5H3zM5 12v7h5v-7m4 0v7h5v-7', footer: 'M3 4h18v16H3zM3 15h18',
}
export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg width="19" height="19" aria-hidden="true" className={name === 'next' || name === 'back' ? 'rtl:scale-x-[-1]' : ''}
    viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}

export function Tile({ link }: { link?: MenuLink }) {
  const photo = link && photos.get(new URLSearchParams(link.url.split('?')[1]).get('category_slug') ?? '')
  return <span className="me-tile">{photo ? <img src={`/g1/nav-${photo}.webp`} alt="" /> : <Icon name={link ? 'link' : 'folder'} />}</span>
}

type Area = keyof MenuTree
export function Locations({ active, menu, select }: { active: Area; menu: MenuTree; select: (area: Area) => void }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const titles = { header: i18n.t('Header'), mega: i18n.t('Mega menu'), footer: i18n.t('Footer') }
  return <nav className="me-locations" aria-label={i18n.t('Menu location')}>
    {(['header', 'mega', 'footer'] as const).map(area => <button key={area} aria-pressed={active === area} onClick={() => select(area)}>
      <Icon name={area} />{titles[area]}<small>{menu[area].reduce((sum, g) => sum + g.items.length, 0).toLocaleString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en')}</small>
    </button>)}
  </nav>
}

export function Destination({ link, pages, known, change }: {
  link: MenuLink; pages: MenuLink[]; known: boolean; change: (url: string) => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  return <div className="me-route">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <label htmlFor="menu-url">{i18n.t('Internal destination')}</label>
      <small className={known ? 'me-ok' : 'me-error'}><Icon name={known ? 'check' : 'issue'} />{known ? i18n.t('Known page') : i18n.t('Unknown page')}</small>
    </div>
    <input id="menu-url" value={link.url} dir="ltr" spellCheck={false} aria-invalid={!known} aria-describedby="menu-hint"
      onChange={event => change(event.target.value)} />
    <small id="menu-hint" className={known ? '' : 'me-error'}>{known ? i18n.t('Select another page or enter a store path.') : i18n.t('This path does not match a known store page.')}</small>
    <label htmlFor="menu-page">{i18n.t('Known store pages')}</label>
    <select id="menu-page" value="" onChange={event => change(event.target.value)}>
      <option value="" disabled>{i18n.t('Choose a page')}</option>
      {pages.map(p => <option value={p.url} key={p.url}>{p[locale]} · {p.url}</option>)}
    </select>
  </div>
}
