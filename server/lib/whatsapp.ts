const ULTRAMSG_INSTANCE = process.env.ULTRAMSG_INSTANCE || ''
const ULTRAMSG_TOKEN = process.env.ULTRAMSG_TOKEN || ''
const ULTRAMSG_TO = process.env.ULTRAMSG_TO || ''
const CALLMEBOT_PHONE = process.env.WHATSAPP_NOTIFY_NUMBER || ''
const CALLMEBOT_APIKEY = process.env.WHATSAPP_CALLMEBOT_APIKEY || ''

async function sendUltraMsg(message: string): Promise<boolean> {
  if (!ULTRAMSG_INSTANCE || !ULTRAMSG_TOKEN || !ULTRAMSG_TO) return false
  try {
    const res = await fetch(`https://api.ultramsg.com/${ULTRAMSG_INSTANCE}/messages/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: ULTRAMSG_TOKEN,
        to: ULTRAMSG_TO,
        body: message.substring(0, 4000),
      }),
      signal: AbortSignal.timeout(10000),
    })
    const json = await res.json() as { status?: string }
    if (json.status === 'success' || res.ok) {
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

async function sendCallMeBot(message: string): Promise<void> {
  if (!CALLMEBOT_PHONE || !CALLMEBOT_APIKEY) return
  try {
    const encoded = encodeURIComponent(message.substring(0, 4000))
    const url = `https://api.callmebot.com/whatsapp.php?phone=${CALLMEBOT_PHONE}&text=${encoded}&apikey=${CALLMEBOT_APIKEY}`
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
    const body = await res.text()
    if (body.includes('ERROR') || body.includes('invalid') || body.includes('Too many requests')) {
      console.error('CallMeBot error:', res.status, body)
    } else {
      console.info('WhatsApp (CallMeBot) notification sent')
    }
  } catch (err) {
    console.error('CallMeBot failed:', err)
  }
}

export async function sendWhatsAppNotification(message: string): Promise<void> {
  const sent = await sendUltraMsg(message)
  if (!sent) {
    await sendCallMeBot(message)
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
