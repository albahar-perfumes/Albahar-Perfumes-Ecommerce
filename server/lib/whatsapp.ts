async function sendUltraMsg(message: string): Promise<boolean> {
  const instance = process.env.ULTRAMSG_INSTANCE
  const token = process.env.ULTRAMSG_TOKEN
  const to = process.env.ULTRAMSG_TO
  if (!instance || !token || !to) return false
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
    // Bug fix: previously `json.status === 'success' || res.ok` treated ANY
    // 2xx HTTP response as a successful send, even when the JSON body
    // reported an error (e.g. expired/invalid instance token). That meant a
    // misconfigured UltraMsg could silently "succeed" and block the
    // CallMeBot fallback from ever running. Require both conditions.
    let json: { status?: string } = {}
    try { json = await res.json() as { status?: string } } catch { /* non-JSON response */ }
    if (res.ok && json.status === 'success') {
      console.info('WhatsApp (UltraMsg) notification sent')
      return true
    }
    console.error('UltraMsg error:', res.status, json)
    return false
  } catch (err) {
    console.error('UltraMsg failed:', err)
    return false
  }
}

export async function sendCallMeBot(message: string): Promise<void> {
  const phone = process.env.WHATSAPP_NOTIFY_NUMBER
  const apikey = process.env.WHATSAPP_CALLMEBOT_APIKEY
  if (!phone || !apikey) {
    // Previously this was a silent no-op — on the VPS this meant WhatsApp
    // notifications failed with ZERO trace in the logs, making it impossible
    // to diagnose remotely. Always log loudly instead.
    console.error(
      'CallMeBot NOT sent — missing env var(s):',
      !phone ? 'WHATSAPP_NOTIFY_NUMBER' : null,
      !apikey ? 'WHATSAPP_CALLMEBOT_APIKEY' : null,
      '— check the .env file on the server (docker compose exec app printenv | grep WHATSAPP) and restart with `docker compose up -d` (a plain `restart` does NOT reload changed .env values).',
    )
    return
  }
  try {
    const encoded = encodeURIComponent(message.substring(0, 4000))
    const url = `https://api.callmebot.com/whatsapp.php?phone=${phone}&text=${encoded}&apikey=${apikey}`
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
    const body = await res.text()
    if (body.includes('ERROR') || body.includes('invalid') || body.includes('Too many requests')) {
      console.error('CallMeBot error:', res.status, body)
    } else {
      console.info('WhatsApp (CallMeBot) notification sent')
    }
  } catch (err) {
    // Network-level failure (DNS, timeout, connection refused). This is the
    // exact symptom reported for the VPS: works locally, silently fails in
    // prod. Logging it clearly lets `docker compose logs -f app` reveal
    // whether it's a config problem or an outbound-connectivity problem.
    console.error('CallMeBot failed (network/DNS/timeout) — check the VPS can reach api.callmebot.com:', err)
  }
}

export async function sendWhatsAppNotification(message: string): Promise<void> {
  try {
    const sent = await sendUltraMsg(message)
    if (!sent) {
      await sendCallMeBot(message)
    }
  } catch (err) {
    // Belt-and-suspenders: never let a notification failure bubble up and
    // affect the order/webhook flow that called this.
    console.error('sendWhatsAppNotification failed unexpectedly:', err)
  }
}

/**
 * Startup sanity check — call once when the server boots. Logs a loud
 * warning if WhatsApp notifications are misconfigured, instead of finding
 * out only when a real customer order fails to notify.
 */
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
