import { expect, test } from '@playwright/test'

for (const { name, stored, url, locale, denied } of [
  { name: 'English link on first visit', stored: null, url: '/?lang=en', locale: 'en' },
  { name: 'legacy English preference', stored: 'en', url: '/', locale: 'en' },
  { name: 'saved Arabic preference', stored: '"ar"', url: '/?lang=en', locale: 'ar' },
  { name: 'English JSON with whitespace', stored: ' \n"en"\t', url: '/?lang=ar', locale: 'en' },
  { name: 'Arabic JSON with whitespace', stored: '\t"ar"\n', url: '/?lang=en', locale: 'ar' },
  { name: 'escaped JSON on checkout', stored: '"\\u0065n"', url: '/checkout?lang=ar', locale: 'en' },
  { name: 'unavailable browser storage', stored: null, url: '/?lang=en', locale: 'en', denied: true },
  { name: 'default language', stored: null, url: '/', locale: 'ar' },
]) {
  test(name, async ({ page, baseURL }) => {
    await page.route('**/*', route => {
      const target = new URL(route.request().url())
      if (target.origin !== baseURL) return route.abort()
      if (target.pathname === '/api/homepage') return route.fulfill({ json: { ok: true, data: null } })
      if (target.pathname.startsWith('/api/')) return route.fulfill({ json: { ok: true, data: [], total: 0 } })
      if (target.pathname.startsWith('/imgs/')) return route.fulfill({ status: 204 })
      return route.continue()
    })
    if (denied) await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Storage disabled', 'SecurityError') } })
    })
    if (stored) await page.addInitScript(value => localStorage.setItem('locale', value), stored)
    await page.goto(url)
    if (url.startsWith('/checkout')) await expect(page.getByText('No items to checkout')).toBeVisible()
    else {
      const title = locale === 'ar' ? 'مسك الزعفران' : 'Saffron Musk'
      const hero = page.getByRole('region', { name: title })
      await expect(hero.getByRole('heading', { level: 1 })).toHaveText(title)
      await expect(hero.locator('picture source')).toHaveAttribute('srcset', '/g1/portrait.webp')
    }
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr')
    if (!denied) await expect.poll(() => page.evaluate(() => localStorage.getItem('locale'))).toBe(JSON.stringify(locale))
  })
}
