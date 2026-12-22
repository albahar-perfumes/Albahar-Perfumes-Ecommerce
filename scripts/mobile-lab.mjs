import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import lighthouse from 'lighthouse'
import puppeteer from 'puppeteer-core'
import { listen, product, productPath } from './mobile-fixtures.mjs'

const client = createRequire(new URL('../client/package.json', import.meta.url))
const executablePath = client('@playwright/test').chromium.executablePath()
const pages = [
  { name: 'Home', path: '/', selector: `main section a[href="${productPath}"]`, image: 'section picture img' },
  { name: 'Listing', path: '/products', selector: 'main h2' },
  { name: 'Product', path: productPath, selector: 'main h1' },
  { name: 'Cart', path: '/cart', selector: 'main a[href="/checkout"]', seedCart: true },
  { name: 'Checkout', path: '/checkout', selector: 'main input[type=email]', seedCart: true },
]
const clsLimit = 0.1
const port = Number(process.env.MOBILE_LAB_PORT ?? 53137)
const origin = `http://127.0.0.1:${port}`

async function measure(browser, { path, selector, seedCart, image = `img[src="/imgs/${JSON.parse(product.images)[0]}"]` }, lang) {
  const context = await browser.createBrowserContext()
  try {
    const page = await context.newPage()
    if (seedCart) {
      await page.evaluateOnNewDocument((local, items) => {
        if (location.origin === local) localStorage.setItem('cart', JSON.stringify(items))
      }, origin, [{ product, quantity: 1 }])
    }
    const url = `${origin}${path}?lang=${lang}`
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`) })
    // A same-origin blank page keeps the navigation URL in Chromium's trace.
    const { lhr } = await lighthouse(url, { onlyCategories: ['performance'], formFactor: 'mobile', blankPage: `${origin}/lab-blank.html` }, undefined, page)
    if (lhr.runtimeError) throw Error(lhr.runtimeError.message)
    const ready = await page.evaluate(async (selector, lang, product, imageSelector) => {
      const main = document.querySelector('main')
      // Resetting mobile emulation can switch a responsive product image back to 1x.
      const image = main?.querySelector(imageSelector)
      if (!image || !main.innerText.includes(product)) return false
      await image.decode()
      return document.documentElement.lang === lang && document.querySelector(selector) && image.naturalWidth > 0
    }, selector, lang, product[`name_${lang}`], image)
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
  for (const page of pages) {
    for (const lang of ['ar', 'en']) {
      const runs = []
      for (let i = 0; i < 3; i++) runs.push(await measure(browser, page, lang))
      const median = key => runs.map(run => run[key]).sort((a, b) => a - b)[1]
      const result = { name: page.name, lang, cls: median('cls'), lcp: Math.round(median('lcp')), score: median('score') }
      console.log(result)
      results.push({ ...result, passed: result.cls < clsLimit, runs })
    }
  }
  const file = `mobile-${started.replaceAll(':', '-')}.md`
  await writeFile(file, report(results, started, await browser.version()))
  console.log(`Medians and individual runs saved to ${file}`)
  if (results.some(row => !row.passed)) process.exitCode = 1
} finally {
  server.close()
  await browser?.close()
}

function report(results, started, browserVersion) {
  return [
    `# Mobile shopping pages, ${started.slice(0, 10)}`, '',
    `Local fixtures, ${started}. Lighthouse ${results[0].runs[0].version} mobile, ${browserVersion}.`, '',
    `Each row shows the median of three cold loads. The target is CLS below ${clsLimit}.`, '',
    '| Page | Language | CLS | LCP in ms | Performance out of 100 | Target |',
    '| --- | --- | ---: | ---: | ---: | --- |',
    ...results.map(r => `| ${r.name} | ${r.lang} | ${r.cls.toFixed(5)} | ${r.lcp} | ${r.score} | ${r.passed ? 'Pass' : 'Fail'} |`),
    '', '## Individual loads', '',
    '| Page | Language | CLS | LCP in ms | Performance out of 100 |',
    '| --- | --- | --- | --- | --- |',
    ...results.map(({ name, lang, runs }) => `| ${name} | ${lang} | ${runs.map(r => r.cls.toFixed(5)).join(', ')} | ${runs.map(r => Math.round(r.lcp)).join(', ')} | ${runs.map(r => r.score).join(', ')} |`),
  ].join('\n') + '\n'
}
