export async function sendWhatsAppNotification(message: string): Promise<void> {
  const phone = process.env.WHATSAPP_NOTIFY_NUMBER
  const apiKey = process.env.WHATSAPP_CALLMEBOT_APIKEY

  if (!phone || !apiKey) {
    console.warn('WhatsApp notifications not configured — skipping. Set WHATSAPP_NOTIFY_NUMBER and WHATSAPP_CALLMEBOT_APIKEY in .env')
    return
  }

  try {
    const encoded = encodeURIComponent(message.substring(0, 4000))
    const url = `https://api.callmebot.com/whatsapp.php?phone=${phone}&text=${encoded}&apikey=${apiKey}`
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
    const body = await res.text()
    if (body.includes('ERROR') || body.includes('invalid') || body.includes('Too many requests')) {
      console.error('CallMeBot API error:', res.status, body)
    } else {
      console.info('WhatsApp notification sent:', message.substring(0, 50))
    }
  } catch (err) {
    console.error('WhatsApp notification failed:', err)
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
