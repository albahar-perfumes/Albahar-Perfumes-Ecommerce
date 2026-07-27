import { test, expect } from '@playwright/test'

const EXPRESS_URL = 'http://localhost:3001'

test.describe('SEO & prerendering', () => {
  test('homepage has valid HTML structure', async ({ page }) => {
    const response = await page.goto('/')
    const html = await response?.text() || ''
    expect(html).toContain('<!doctype html>')
    expect(html).toContain('<meta charset="UTF-8"')
    expect(html).toContain('viewport')
    expect(html).toContain('<div id="root">')
    expect(response?.status()).toBe(200)
  })

  test('all public static pages return 200', async ({ page }) => {
    for (const p of ['/products', '/services', '/contact', '/terms', '/blog']) {
      const res = await page.goto(p)
      expect(res?.status(), `Expected ${p} to return 200`).toBe(200)
    }
  })

  test('product page loads without error', async ({ page }) => {
    const res = await page.goto('/products/al-qamar-musk-oil-kuwait-pure-long-lasting-fragrance-albahar-perfumes')
    await page.waitForLoadState('networkidle')
    expect(res?.status()).toBe(200)
  })

  test('blog page renders h1 after hydration', async ({ page }) => {
    await page.goto('/blog')
    await page.waitForLoadState('networkidle')
    await expect(page.locator('h1')).toBeVisible({ timeout: 10000 })
  })

  test('SPA fallback pages return 200', async ({ page }) => {
    for (const p of ['/cart', '/checkout', '/login']) {
      const res = await page.goto(p)
      expect(res?.status(), `Expected ${p} to return 200`).toBe(200)
    }
  })

  test('robots.txt serves from Express', async ({ page }) => {
    await page.goto(`${EXPRESS_URL}/robots.txt`)
    const text = await page.content()
    expect(text).toContain('sitemap')
  })

  test('sitemap.xml is served from Express and includes blog', async ({ page }) => {
    await page.goto(`${EXPRESS_URL}/sitemap.xml`)
    const text = await page.content()
    expect(text).toContain('<urlset')
    expect(text).toContain('/blog')
  })
})
