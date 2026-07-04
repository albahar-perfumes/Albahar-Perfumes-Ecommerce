process.loadEnvFile('.env')

const PHONE = process.env.WHATSAPP_NOTIFY_NUMBER || ''
const APIKEY = process.env.WHATSAPP_CALLMEBOT_APIKEY || ''

if (!PHONE || !APIKEY) {
  console.error('❌ Missing env vars: WHATSAPP_NOTIFY_NUMBER and/or WHATSAPP_CALLMEBOT_APIKEY')
  console.error('   Set them in your .env file (project root)')
  process.exit(1)
}

const testMessage = `✅ CallMeBot diagnostic test

🕐 Timestamp: ${new Date().toISOString()}
📞 Phone: ${PHONE}
🔑 API key: ${APIKEY.slice(0, 4)}***
🌐 API URL: https://api.callmebot.com/whatsapp.php

If you received this message, CallMeBot is configured correctly.`

const encoded = encodeURIComponent(testMessage)
const url = `https://api.callmebot.com/whatsapp.php?phone=${PHONE}&text=${encoded}&apikey=${APIKEY}`

console.log('🚀 Sending CallMeBot diagnostic...')
console.log(`   URL length: ${url.length} chars`)

void (async () => {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)

    const res = await fetch(url, { signal: controller.signal })
    clearTimeout(timer)

    const body = await res.text()
    console.log(`   HTTP ${res.status} — Response: ${body}`)

    if (res.ok && !body.includes('ERROR') && !body.includes('invalid')) {
      console.log('✅ Success! Check your WhatsApp.')
    } else if (body.includes('Too many requests')) {
      console.error('❌ Rate limited by CallMeBot. Wait and try again.')
      process.exit(2)
    } else if (body.includes('invalid')) {
      console.error('❌ Invalid API key or phone number.')
      process.exit(3)
    } else {
      console.error(`❌ Unexpected response: HTTP ${res.status}`)
      process.exit(4)
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      console.error('❌ Request timed out (15s).')
      process.exit(5)
    }
    console.error('❌ Network error:', err instanceof Error ? err.message : String(err))
    process.exit(6)
  }
})()
