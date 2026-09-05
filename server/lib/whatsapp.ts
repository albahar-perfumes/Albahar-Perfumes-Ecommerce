const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function sendUltraMsgOnce(message: string): Promise<{ delivered: boolean; retryable: boolean }> {
  const instance = process.env.ULTRAMSG_INSTANCE
  const token = process.env.ULTRAMSG_TOKEN
  const to = process.env.ULTRAMSG_TO
  // Not configured is a permanent skip, not a failure to retry.
  if (!instance || !token || !to) return { delivered: false, retryable: false }
  try {
    const res = await fetch(`https://api.ultramsg.com/${instance}/messages/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        to,
        body: message.substring(0, 4000),
      }),
      signal: AbortSignal.timeout(10000),
    })
    let json: { status?: string } = {}
    try { json = await res.json() as { status?: string } } catch { /* non-JSON response */ }
    if (res.ok && json.status === 'success') {
      console.info('WhatsApp (UltraMsg) notification sent')
      return { delivered: true, retryable: false }
    }
    console.error('UltraMsg error:', res.status, json)
    return { delivered: false, retryable: true }
  } catch (err) {
    console.error('UltraMsg failed:', err)
    return { delivered: false, retryable: true }
  }
}

async function sendCallMeBotOnce(message: string): Promise<{ delivered: boolean; retryable: boolean }> {
  const phone = process.env.WHATSAPP_NOTIFY_NUMBER
  const apikey = process.env.WHATSAPP_CALLMEBOT_APIKEY
  if (!phone || !apikey) {
    console.error(
      'CallMeBot NOT sent — missing env var(s):',
      !phone ? 'WHATSAPP_NOTIFY_NUMBER' : null,
      !apikey ? 'WHATSAPP_CALLMEBOT_APIKEY' : null,
      '— check the .env file on the server (docker compose exec app printenv | grep WHATSAPP) and restart with `docker compose up -d` (a plain `restart` does NOT reload changed .env values).',
    )
    return { delivered: false, retryable: false }
  }
  try {
    const encoded = encodeURIComponent(message.substring(0, 4000))
    const url = `https://api.callmebot.com/whatsapp.php?phone=${phone}&text=${encoded}&apikey=${apikey}`
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
    const body = await res.text()
    // A bad key never heals — retrying would be pointless. Rate limits and
    // transient errors do heal, so they are marked retryable.
    if (body.includes('invalid')) {
      console.error('CallMeBot error:', res.status, body)
      return { delivered: false, retryable: false }
    }
    if (body.includes('ERROR') || body.includes('Too many requests')) {
      console.error('CallMeBot error:', res.status, body)
      return { delivered: false, retryable: true }
    }
    console.info('WhatsApp (CallMeBot) notification sent')
    return { delivered: true, retryable: false }
  } catch (err) {
    console.error('CallMeBot failed (network/DNS/timeout) — check the VPS can reach api.callmebot.com:', err)
    return { delivered: false, retryable: true }
  }
}

export async function sendCallMeBot(message: string): Promise<void> {
  await sendCallMeBotOnce(message)
}

// Free-tier WhatsApp APIs throttle bursts: serialize sends (the order
// notification and the dispatch message fire together on every paid order)
// and retry transient failures so an order notification can't be silently
// dropped by the dispatch message racing it.
let sendChain: Promise<unknown> = Promise.resolve()

async function deliverWithRetry(message: string, attempts = 3): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const ultra = await sendUltraMsgOnce(message)
    if (ultra.delivered) return
    const callme = await sendCallMeBotOnce(message)
    if (callme.delivered) return
    if (attempt >= attempts || !(ultra.retryable || callme.retryable)) {
      console.error(`WhatsApp notification gave up after ${attempt} attempt(s): "${message.substring(0, 80)}…"`)
      return
    }
    await sleep(1500 * attempt)
  }
}

export function sendWhatsAppNotification(message: string): Promise<void> {
  const run = sendChain.then(() => deliverWithRetry(message))
  sendChain = run.catch(() => { /* keep the chain alive for future sends */ })
  return run
}

export function checkWhatsAppConfig(): void {
  const usingUltraMsg = !!(process.env.ULTRAMSG_INSTANCE && process.env.ULTRAMSG_TOKEN && process.env.ULTRAMSG_TO)
  const phone = process.env.WHATSAPP_NOTIFY_NUMBER
  const apikey = process.env.WHATSAPP_CALLMEBOT_APIKEY
  const usingCallMeBot = !!(phone && apikey)

  if (!usingUltraMsg && !usingCallMeBot) {
    console.error(
      '⚠️  WhatsApp notifications are NOT configured — order confirmations will not be sent. ' +
      'Set WHATSAPP_NOTIFY_NUMBER and WHATSAPP_CALLMEBOT_APIKEY in .env (or ULTRAMSG_* to use UltraMsg instead).',
    )
    return
  }
  if (!usingUltraMsg && phone && !apikey) {
    console.error('⚠️  WHATSAPP_NOTIFY_NUMBER is set but WHATSAPP_CALLMEBOT_APIKEY is missing — CallMeBot will not send.')
  }
  if (!usingUltraMsg && apikey && !phone) {
    console.error('⚠️  WHATSAPP_CALLMEBOT_APIKEY is set but WHATSAPP_NOTIFY_NUMBER is missing — CallMeBot will not send.')
  }
  if (usingCallMeBot) {
    console.info(`WhatsApp notifications: CallMeBot configured for ${phone.replace(/\d(?=\d{4})/g, '*')}`)
  }
}

export function buildOrderNotification(
  order: { id: number; total: number },
  user: { name_en: string; email: string } | undefined,
  items: { name_en: string; quantity: number; unit_price: number }[],
  shippingAddress?: string,
): string {
  const itemsList = items.map((i) => `- ${i.name_en} × ${i.quantity} (${Number(i.unit_price).toFixed(2)} KWD)`).join('\n')
  return (
    `🛍️ طلب جديد #${order.id}\n` +
    `العميل: ${user?.name_en || 'غير معروف'}\n` +
    `الإيميل: ${user?.email || 'غير معروف'}\n` +
    `المبلغ: ${Number(order.total).toFixed(2)} KWD\n` +
    `المنتجات:\n${itemsList || '(بدون منتجات)'}\n` +
    `العنوان: ${shippingAddress || 'غير محدد'}`
  )
}
