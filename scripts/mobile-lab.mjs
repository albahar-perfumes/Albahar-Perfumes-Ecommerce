import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import lighthouse from 'lighthouse'
import puppeteer from 'puppeteer-core'
import { cart, listen } from './mobile-fixtures.mjs'

const client = createRequire(new URL('../client/package.json', import.meta.url))
const executablePath = client('@playwright/test').chromium.executablePath()
const pages = [
  ['Home', '/', 'main h1'],
  ['Listing', '/products', 'main h2'],
  ['Product', '/products/sample-1', 'main h1'],
  ['Cart', '/cart', 'main a[href="/checkout"]'],
  ['Checkout', '/checkout', 'main input[type=email]'],
]
const port = Number(process.env.MOBILE_LAB_PORT ?? 53137)
const origin = `http://127.0.0.1:${port}`

async function measure(browser, path, selector, lang) {
  const context = await browser.createBrowserContext()
  try {
    const page = await context.newPage()
    if (path === '/cart' || path === '/checkout') {
      await page.evaluateOnNewDocument((local, items) => {
        if (location.origin === local) localStorage.setItem('cart', JSON.stringify(items))
      }, origin, cart)
    }
    const url = `${origin}${path}?lang=${lang}`
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`) })
    const { lhr } = await lighthouse(url, { onlyCategories: ['performance'], formFactor: 'mobile' }, undefined, page)
    if (lhr.runtimeError) throw Error(lhr.runtimeError.message)
    const ready = await page.evaluate((selector, lang, product) => {
      const image = document.querySelector(`main img[alt="${product}"]`)
      return document.documentElement.lang === lang && document.querySelector(selector) && image?.naturalWidth > 0
    }, selector, lang, cart[0].product[`name_${lang}`])
    if (!ready || page.url() !== url || errors.length) throw Error(`Invalid storefront at ${url}: ${errors.join(', ')}`)
    const cls = lhr.audits['cumulative-layout-shift'].numericValue
    const lcp = lhr.audits['largest-contentful-paint'].numericValue
    const score = lhr.categories.performance.score
    if (![cls, lcp, score].every(Number.isFinite)) throw Error(`Missing metrics at ${url}`)
    return { cls, lcp, score: Math.round(score * 100), version: lhr.lighthouseVersion }
  } finally {
    await context.close()
  }
}

const server = listen(port)
await once(server, 'listening')
let browser
try {
  browser = await puppeteer.launch({ executablePath, args: ['--proxy-server=127.0.0.1:0', '--proxy-bypass-list=127.0.0.1'] })
  const started = new Date().toISOString()
  const results = []
  for (const [name, path, selector] of pages) {
    for (const lang of ['ar', 'en']) {
      const runs = []
      for (let i = 0; i < 3; i++) runs.push(await measure(browser, path, selector, lang))
      const median = key => runs.map(run => run[key]).sort((a, b) => a - b)[1]
      const result = { name, lang, cls: median('cls'), lcp: Math.round(median('lcp')), score: median('score') }
      console.log(result)
      results.push({ ...result, runs })
    }
  }
  const file = `mobile-${started.replaceAll(':', '-')}.md`
  const report = [
    `# Mobile shopping pages, ${started.slice(0, 10)}`, '',
    `Local fixtures, ${started}. Lighthouse ${results[0].runs[0].version} mobile, ${await browser.version()}.`, '',
    'Each row shows the median of three cold loads. The target is CLS below 0.1.', '',
    '| Page | Language | CLS | LCP in ms | Performance out of 100 | Target |',
    '| --- | --- | ---: | ---: | ---: | --- |',
    ...results.map(r => `| ${r.name} | ${r.lang} | ${r.cls.toFixed(5)} | ${r.lcp} | ${r.score} | ${r.cls < 0.1 ? 'Pass' : 'Fail'} |`),
    '', '## Individual loads', '',
    '| Page | Language | CLS | LCP in ms | Performance out of 100 |',
    '| --- | --- | --- | --- | --- |',
    ...results.map(({ name, lang, runs }) => `| ${name} | ${lang} | ${runs.map(r => r.cls.toFixed(5)).join(', ')} | ${runs.map(r => Math.round(r.lcp)).join(', ')} | ${runs.map(r => r.score).join(', ')} |`),
  ]
  await writeFile(file, report.join('\n') + '\n')
  console.log(`Medians and individual runs saved to ${file}`)
  if (results.some(row => row.cls >= 0.1)) process.exitCode = 1
} finally {
  server.close()
  await browser?.close()
}
