import { createContext, useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { getCategories, getProducts } from '../lib/api/products'
import type { Category, Product } from '../lib/types'
import { productUrl } from '../lib/shopNavigation'
import { served } from '../lib/loadedProducts'
import { matchMenuPage } from '../../../server/lib/menu'
import { useLocale } from '../contexts/LocaleContext'

export const photos = new Map([
  ['perfumes', 'perfume'], ['oud-oils', 'oud'], ['incense', 'bakhoor'],
  ['musk-oils', 'musk'], ['flower-oils', 'rose'], ['gifts', 'gifts'],
])
const order = [...photos.keys()]
const rank = (slug: string) => photos.has(slug) ? order.indexOf(slug) : order.length

export const GiftContext = createContext<{
  giftUrl?: string
  /** Undefined while it loads, and null if the shop has no set or it could not be loaded. */
  discovery?: Product | null
  failed: boolean; retry: () => void
}>({ failed: false, retry: () => {} })

export function useShopDepartments(enabled: boolean, showShelf: boolean) {
  const { locale } = useLocale()
  const { i18n } = useLingui()
  // Undefined while the list loads, and null if it could not be loaded.
  const [categories, setCategories] = useState<Category[] | null | undefined>(served?.categories)
  const [requested, setRequested] = useState(false)
  const [discovery, setDiscovery] = useState<Product | null>()
  const [failed, setFailed] = useState(false)
  const [previousShelf, setPreviousShelf] = useState(showShelf)
  // Both the category and its fallback can change while the shopper is away.
  if (previousShelf !== showShelf) {
    setPreviousShelf(showShelf)
    setCategories(undefined)
    setDiscovery(undefined)
    setRequested(false)
    setFailed(false)
  }
  const [revision, setRevision] = useState(0)
  const footer = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    getCategories(controller.signal, 'no-cache').then(data => {
      if (!controller.signal.aborted) setCategories(data)
    }).catch(() => {
      if (controller.signal.aborted) return
      setCategories(previous => previous ?? null)
      setFailed(true)
    })
    return () => controller.abort()
  }, [enabled, revision, showShelf])

  // The seed has no Gifts category. Resolve the live set when the links are needed.
  const hasGifts = categories?.some(category => category.slug === 'gifts')
  useEffect(() => {
    if (!enabled || showShelf || requested || !footer.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setRequested(true)
    }, { rootMargin: '200px' })
    observer.observe(footer.current)
    return () => observer.disconnect()
  }, [enabled, showShelf, requested])

  const needDiscovery = showShelf || (requested && hasGifts === false)
  useEffect(() => {
    if (!enabled || !needDiscovery) return
    const controller = new AbortController()
    getProducts({ sku: 'PERF-DISCOVERY', limit: '1' }, controller.signal).then(items => {
      if (!controller.signal.aborted) setDiscovery(items.find(item => item.sku === 'PERF-DISCOVERY' && item.slug && matchMenuPage(`/products/${item.slug}`)) ?? null)
    }).catch(() => {
      if (controller.signal.aborted) return
      setDiscovery(previous => previous ?? null)
      setFailed(true)
    })
    return () => controller.abort()
  }, [enabled, needDiscovery, showShelf, revision])

  const departments = (categories ?? []).filter(c => c.slug !== 'services').map(category => ({
    to: `/products?${new URLSearchParams({ category_slug: category.slug })}`,
    label: (locale === 'ar' ? category.name_ar : category.name_en) || category.name_ar || category.name_en,
    photo: photos.get(category.slug),
    slug: category.slug,
  }))
  departments.sort((a, b) => rank(a.slug) - rank(b.slug))
  if (hasGifts === false && discovery) {
    departments.push({ to: productUrl(discovery.slug), label: i18n.t('Gifts'), photo: 'gifts', slug: 'gifts' })
  }
  const giftUrl = departments.find(item => item.slug === 'gifts')?.to
  const retry = () => {
    setFailed(false)
    setCategories(previous => previous ?? undefined)
    setDiscovery(previous => previous ?? undefined)
    setRevision(n => n + 1)
  }
  return { categories, departments, footer, requestGift: () => setRequested(true), gift: { giftUrl, discovery, failed, retry } }
}

export type ShopDepartments = ReturnType<typeof useShopDepartments>['departments']
