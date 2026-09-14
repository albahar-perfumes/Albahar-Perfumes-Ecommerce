import { test, expect, type Page, type CDPSession } from '@playwright/test'

export interface PageAudit {
  path: string
  title: string
  consoleErrors: string[]
  consoleWarnings: string[]
  pageErrors: string[]
  failedRequests: { url: string; status: number }[]
  horizontalOverflow: boolean
  overflowElements: { tag: string; cls: string; width: number; right: number }[]
  tinyText: { tag: string; cls: string; size: number }[]
  smallTapTargets: { tag: string; cls: string; text: string; w: number; h: number }[]
  formControlsBelow16: { tag: string; cls: string; size: number }[]
  perf: {
    lcpMs: number | null
    ttfbMs: number | null
    requestCount: number
    transferredKb: number
    slowest: { url: string; ms: number }[]
  }
  imagesMissingDimensions: string[]
}

// Keep dev/noise out of the report without hiding real problems.
const CONSOLE_NOISE = [
  /Download the React DevTools/i,
  /\[vite\]/i,
  /sentry/i,
  /React Router Future Flag/i,
  /Autofocus processing/i,
  /favicon/i,
  /Third-party cookie/i,
  /Goog_?le/i,
]

const IGNORED_FAILURES = [/\/api\/auth\/me/, /\/api\/profile/, /40[134]/, /favicon/]

const PAGES = [
  '/',
  '/products',
  '/services',
  '/contact',
  '/terms',
  '/blog',
  '/login',
  '/signup',
  '/cart',
  '/complaints',
  '/nda-request',
  '/forgot-password',
]

async function installTracking(page: Page): Promise<PageAudit> {
  await page.addInitScript(() => {
    const w = window as Window & { __lcpMs?: number }
    const observer = new PerformanceObserver((list) => {
      const entries = list.getEntries()
      if (entries.length) w.__lcpMs = entries[entries.length - 1].startTime
    })
    observer.observe({ type: 'largest-contentful-paint', buffered: true })
  })

  const audit: PageAudit = {
    path: '',
    title: '',
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
    horizontalOverflow: false,
    overflowElements: [],
    tinyText: [],
    smallTapTargets: [],
    formControlsBelow16: [],
    perf: { lcpMs: null, ttfbMs: null, requestCount: 0, transferredKb: 0, slowest: [] },
    imagesMissingDimensions: [],
  }

  page.on('console', (msg) => {
    const text = msg.text()
    if (CONSOLE_NOISE.some((re) => re.test(text))) return
    if (msg.type() === 'error') audit.consoleErrors.push(text)
    if (msg.type() === 'warning') audit.consoleWarnings.push(text)
  })
  page.on('pageerror', (err) => audit.pageErrors.push(String(err)))
  page.on('response', (res) => {
    const status = res.status()
    if (status >= 400 && !IGNORED_FAILURES.some((re) => re.test(res.url()))) {
      audit.failedRequests.push({ url: res.url(), status })
    }
  })

  return audit
}

async function captureNetworkStats(page: Page, audit: PageAudit): Promise<void> {
  // Chromium only (CDP). Other engines fall back to the resource timing API below.
  let session: CDPSession | null = null
  try {
    session = await page.context().newCDPSession(page)
  } catch {
    session = null
  }

  const stats = await page.evaluate(() => {
    const w = window as Window & { __lcpMs?: number }
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[]
    const transferred = resources.reduce((sum, r) => sum + (r.transferSize || 0), 0) + (nav?.transferSize || 0)
    const slowest = [...resources]
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 5)
      .map((r) => ({ url: r.name.replace(location.origin, ''), ms: Math.round(r.duration) }))
    return {
      lcpMs: w.__lcpMs != null ? Math.round(w.__lcpMs) : null,
      ttfbMs: nav ? Math.round(nav.responseStart) : null,
      requestCount: resources.length + 1,
      transferredKb: Math.round(transferred / 1024),
      slowest,
    }
  })
  audit.perf = stats
}

async function auditLayout(page: Page, audit: PageAudit): Promise<void> {
  const layout = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const result = {
      horizontalOverflow: document.documentElement.scrollWidth > vw + 1,
      overflowElements: [] as { tag: string; cls: string; width: number; right: number }[],
      tinyText: [] as { tag: string; cls: string; size: number }[],
      formControlsBelow16: [] as { tag: string; cls: string; size: number }[],
      smallTapTargets: [] as { tag: string; cls: string; text: string; w: number; h: number }[],
      imagesMissingDimensions: [] as string[],
    }

    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      if (el.closest('[aria-hidden="true"]') || el.classList.contains('sr-only')) continue
      const rect = el.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      const style = getComputedStyle(el)
      if (style.position === 'fixed') continue

      // Elements poking outside the viewport cause sideways scrolling on phones.
      if (rect.right > vw + 2 || rect.left < -2) {
        if (result.overflowElements.length < 10) {
          result.overflowElements.push({
            tag: el.tagName.toLowerCase(),
            cls: (el.className as string).toString().slice(0, 80),
            width: Math.round(rect.width),
            right: Math.round(rect.right),
          })
        }
      }

      const tag = el.tagName.toLowerCase()
      const isImg = tag === 'img'
      if (isImg && (!el.getAttribute('width') || !el.getAttribute('height'))) {
        const hasAspect = style.aspectRatio && style.aspectRatio !== 'auto'
        if (!hasAspect && result.imagesMissingDimensions.length < 10) {
          result.imagesMissingDimensions.push(el.getAttribute('src')?.slice(0, 80) || tag)
        }
      }

      if (!el.children.length && el.textContent?.trim()) {
        const size = parseFloat(style.fontSize)
        if (size < 11 && result.tinyText.length < 10) {
          result.tinyText.push({ tag, cls: (el.className as string).toString().slice(0, 60), size })
        }
      }

      // iOS Safari auto-zooms the page when focusing a control under 16px.
      const formControl = tag === 'input' || tag === 'select' || tag === 'textarea'
      if (formControl && result.formControlsBelow16.length < 10) {
        const size = parseFloat(style.fontSize)
        if (size > 0 && size < 16) {
          result.formControlsBelow16.push({ tag, cls: (el.className as string).toString().slice(0, 60), size })
        }
      }

      const interactive = tag === 'a' || tag === 'button' || el.getAttribute('role') === 'button'
      if (interactive && style.visibility !== 'hidden' && style.display !== 'none') {
        const w = Math.round(rect.width)
        const h = Math.round(rect.height)
        if (w > 0 && h > 0 && (w < 40 || h < 40) && result.smallTapTargets.length < 15) {
          result.smallTapTargets.push({
            tag,
            cls: (el.className as string).toString().slice(0, 60),
            text: el.textContent?.trim().slice(0, 30) || '',
            w,
            h,
          })
        }
      }
    }
    return result
  })

  audit.horizontalOverflow = layout.horizontalOverflow
  audit.overflowElements = layout.overflowElements
  audit.tinyText = layout.tinyText
  audit.formControlsBelow16 = layout.formControlsBelow16
  audit.smallTapTargets = layout.smallTapTargets
  audit.imagesMissingDimensions = layout.imagesMissingDimensions
}

for (const path of PAGES) {
  test(`mobile audit: ${path}`, async ({ page }) => {
    const audit = await installTracking(page)
    audit.path = path

    await page.goto(path, { waitUntil: 'networkidle' })
    audit.title = await page.title()

    // Let fonts/images/lazy content settle before measuring layout.
    await page.waitForTimeout(700)

    await captureNetworkStats(page, audit)
    await auditLayout(page, audit)

    console.log(`AUDIT_JSON: ${JSON.stringify(audit)}`)

    // Hard assertions: broken pages and sideways scrolling are always bugs.
    expect(audit.pageErrors, `uncaught JS errors on ${path}`).toEqual([])
    expect(audit.horizontalOverflow, `horizontal overflow on ${path}: ${JSON.stringify(audit.overflowElements.slice(0, 5))}`).toBe(false)
  })
}
