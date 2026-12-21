import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { getCategories, getProducts } from '../lib/api/products'
import type { Category } from '../lib/types'
import { useLocale } from '../contexts/LocaleContext'

const photos = new Map([
  ['perfumes', 'perfume'], ['oud-oils', 'oud'], ['incense', 'bakhoor'],
  ['musk-oils', 'musk'], ['flower-oils', 'rose'], ['gifts', 'gifts'],
])
const order = [...photos.keys()]
const rank = (slug: string) => photos.has(slug) ? order.indexOf(slug) : order.length

export function useShopDepartments(enabled: boolean) {
  const { locale } = useLocale()
  const { i18n } = useLingui()
  const [categories, setCategories] = useState<Category[]>()
  const [requested, setRequested] = useState(false)
  const [gift, setGift] = useState('')
  const footer = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    getCategories(controller.signal).then(data => {
      if (!controller.signal.aborted) setCategories(data)
    }).catch(error => { if (!controller.signal.aborted) console.error('Categories fetch failed', error) })
    return () => controller.abort()
  }, [enabled])

  // The seed has no Gifts category. Resolve the live set when the links are needed.
  const hasGifts = categories?.some(category => category.slug === 'gifts')
  useEffect(() => {
    if (!enabled || requested || !footer.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setRequested(true)
    }, { rootMargin: '200px' })
    observer.observe(footer.current)
    return () => observer.disconnect()
  }, [enabled, requested])

  useEffect(() => {
    if (!enabled || !requested || hasGifts !== false) return
    const controller = new AbortController()
    getProducts({ sku: 'PERF-DISCOVERY', limit: '1' }, controller.signal).then(([item]) => {
      if (!controller.signal.aborted && item?.sku === 'PERF-DISCOVERY') setGift(item.slug)
    }).catch(error => { if (!controller.signal.aborted) console.error('Gift lookup failed', error) })
    return () => controller.abort()
  }, [enabled, requested, hasGifts])

  const departments = (categories ?? []).filter(c => c.slug !== 'services').map(category => ({
    to: `/products?${new URLSearchParams({ category_slug: category.slug })}`,
    label: (locale === 'ar' ? category.name_ar : category.name_en) || category.name_ar || category.name_en,
    photo: photos.get(category.slug),
    slug: category.slug,
  }))
  if (gift && !hasGifts) departments.push({ to: `/products/${gift}`, label: i18n.t('Gifts'), photo: 'gifts', slug: 'gifts' })
  departments.sort((a, b) => rank(a.slug) - rank(b.slug))
  return { departments, footer, requestGift: () => setRequested(true) }
}

export type ShopDepartments = ReturnType<typeof useShopDepartments>['departments']
