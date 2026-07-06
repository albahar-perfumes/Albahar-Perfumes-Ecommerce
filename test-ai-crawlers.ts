const BASE_URL = process.env.TEST_URL || 'http://localhost:5173'

const AI_BOTS: Array<{ name: string; ua: string }> = [
  { name: 'Google-Extended', ua: 'Google-Extended' },
  { name: 'GPTBot', ua: 'GPTBot/1.0 (+https://openai.com/gptbot)' },
  { name: 'ChatGPT-User', ua: 'ChatGPT-User/1.0' },
  { name: 'ClaudeBot', ua: 'ClaudeBot/1.0 (+https://anthropic.com/claudebot)' },
  { name: 'anthropic-ai', ua: 'anthropic-ai/1.0' },
  { name: 'CCBot', ua: 'CCBot/2.0 (https://commoncrawl.org/faq/)' },
  { name: 'PerplexityBot', ua: 'PerplexityBot/1.0' },
]

const ROUTES = ['/', '/products', '/contact', '/services', '/terms']

const API_ROUTES = ['/api/products', '/api/categories', '/api/products/featured', '/api/health']

async function testUserAgent(name: string, ua: string, url: string): Promise<{ status: number; allow: boolean }> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': ua },
      signal: AbortSignal.timeout(10000),
    })
    return { status: res.status, allow: res.status < 400 }
  } catch (err) {
    return { status: 0, allow: false }
  }
}

async function testRobotsTxt(name: string, ua: string): Promise<string> {
  try {
    const res = await fetch(`${BASE_URL}/robots.txt`, {
      headers: { 'User-Agent': ua },
      signal: AbortSignal.timeout(5000),
    })
    return res.ok ? '✅ found' : `❌ HTTP ${res.status}`
  } catch {
    return '❌ unreachable'
  }
}

void (async () => {
  console.log(`🧪 AI Crawler Accessibility Test`)
  console.log(`   Target: ${BASE_URL}`)
  console.log()

  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  console.log('1. robots.txt availability')
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  for (const bot of AI_BOTS) {
    const result = await testRobotsTxt(bot.name, bot.ua)
    console.log(`  ${bot.name.padEnd(20)} ${result}`)
  }

  console.log()
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  console.log('2. Public page accessibility (200 OK)')
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  let pagePass = 0
  let pageTotal = 0
  for (const route of ROUTES) {
    const url = `${BASE_URL}${route}`
    for (const bot of [AI_BOTS[0], AI_BOTS[1], AI_BOTS[3]]) {
      pageTotal++
      const r = await testUserAgent(bot.name, bot.ua, url)
      const icon = r.allow ? '✅' : '❌'
      if (r.allow) pagePass++
      console.log(`  ${icon} ${url.padEnd(30)} ${bot.name.padEnd(18)} HTTP ${r.status}`)
    }
  }

  console.log()
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  console.log('3. API routes (should return 200 or 401/404)')
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  let apiPass = 0
  let apiTotal = 0
  for (const route of API_ROUTES) {
    const url = `${BASE_URL}${route}`
    apiTotal++
    const r = await testUserAgent('GPTBot', AI_BOTS[1].ua, url)
    if (r.status === 200 || r.status === 401 || r.status === 404) apiPass++
    console.log(`  ${r.status === 200 ? '✅' : '⚠️ '} ${url.padEnd(35)} HTTP ${r.status}`)
  }

  console.log()
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  console.log(`Results: pages ${pagePass}/${pageTotal}  API ${apiPass}/${apiTotal}`)
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
})()
