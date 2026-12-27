import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { fetchApi } from '../lib/api/core'
import { categoryPath, matchMenuPage, policyPages, storePages, type MenuGroup, type MenuLink, type MenuTree } from '../../../server/lib/menu'

export function useCurrentMenuLink() {
  const { pathname, search, hash } = useLocation()
  const params = new URLSearchParams(search)
  return (url: string) => {
    if (pathname === '/products') {
      if (params.get('saved') === '1') return url === '/products?saved=1'
      if (categoryPath.test(url)) return params.get('category_slug') === new URLSearchParams(url.split('?')[1]).get('category_slug')
    }
    return (matchMenuPage(url) ? encodeURI(url) : url) === pathname + search + hash
  }
}

// Only render complete responses with internal paths. The API also checks that each target exists.
function labeled(item: MenuGroup | MenuLink) {
  return typeof item?.ar === 'string' && item.ar.trim() && typeof item.en === 'string' && item.en.trim()
}
function usableLink(link: MenuLink) {
  return labeled(link) && typeof link.url === 'string' && ([...storePages, ...policyPages].some(page => page.url === link.url)
    || categoryPath.test(link.url) || !!matchMenuPage(link.url))
}
function usable(menu: MenuTree | null) {
  return menu?.header?.length === 1 && [menu.header, menu.mega, menu.footer].every(groups =>
    Array.isArray(groups) && groups.every(group => labeled(group) && Array.isArray(group.items) && group.items.every(usableLink)))
}

export function useShopMenu(enabled: boolean) {
  const [menu, setMenu] = useState<MenuTree>()
  useEffect(() => {
    if (!enabled) return
    const ac = new AbortController()
    fetchApi<MenuTree | null>('/menu', undefined, ac.signal).then(data => {
      if (!ac.signal.aborted) setMenu(data && usable(data) ? data : undefined)
    }).catch(() => { if (!ac.signal.aborted) setMenu(undefined) })
    return () => ac.abort()
  }, [enabled])
  return menu
}
