const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Kapso proxies the WhatsApp Cloud API: same payloads, authenticated with a
// project API key instead of a Meta token.
const KAPSO_API = 'https://api.kapso.ai/meta/whatsapp/v24.0'
const REQUIRED_ENV = ['KAPSO_API_KEY', 'KAPSO_PHONE_NUMBER_ID', 'WHATSAPP_NOTIFY_NUMBER'] as const
// Meta's code for a free-form message sent outside the 24-hour window.
const WINDOW_CLOSED = 131047
const TEXT_MAX = 4000
// A template body is capped at 1024 characters once its variables are filled
// in: this is the budget for all variables together.
const TEMPLATE_PARAM_MAX = 900
// Cap for each order template variable except the product list, which gets
// whatever budget the others leave.
const ORDER_PARAM_MAX = 200

// The order template's body variables, in its order: order number, total,
// customer, products, address, delivery.
type OrderTemplateParams = [string, string, string, string, string, string]

// An owner notification: free-form text, plus the order template variables
// when it is a new-order alert.
interface Alert {
  text: string
  templateParams?: OrderTemplateParams
  requireFullText?: boolean
}

export type OrderNotification = Alert & { templateParams: OrderTemplateParams }

// Kapso answers with Meta's `{ error: { code } }` shape for Meta rejections
// and `{ error: string, code: string }` for its own (billing, rate limits).
interface KapsoResponse {
  messages?: { id: string }[]
  error?: { message?: string; code?: number } | string
}

const missingEnv = () => REQUIRED_ENV.filter((key) => !process.env[key])

// WHATSAPP_NOTIFY_NUMBER holds one or more comma-separated owner numbers, in
// any format ("+965 1234 5678, 96587654321"); Kapso wants digits only.
const notifyNumbers = () =>
  (process.env.WHATSAPP_NOTIFY_NUMBER ?? '').split(',').map((n) => n.replace(/\D/g, '')).filter(Boolean)

const maskNumber = (number: string) => number.replace(/\d(?=\d{4})/g, '*')

// Kapso usually pre-checks the window itself and answers with its own string
// error; Meta's numeric code only comes through when the check is left to Meta.
const isWindowClosed = ({ status, body }: { status: number; body: KapsoResponse }) =>
  status === 422 && (typeof body.error === 'object'
    ? body.error.code === WINDOW_CLOSED
    : /24-hour window/i.test(body.error ?? ''))

async function postMessage(to: string, payload: Record<string, unknown>): Promise<{ status: number; body: KapsoResponse }> {
  const res = await fetch(`${KAPSO_API}/${process.env.KAPSO_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { 'X-API-Key': process.env.KAPSO_API_KEY ?? '', 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, ...payload }),
    signal: AbortSignal.timeout(10000),
  })
  let body: KapsoResponse = {}
  try { body = await res.json() as KapsoResponse } catch { /* non-JSON response */ }
  return { status: res.status, body }
}

// Template variables reject newlines, tabs and long runs of spaces, so the
// multi-line notification is collapsed onto one line.
const flattenTemplateText = (message: string) =>
  message.split(/\n+/).map((line) => line.trim()).filter(Boolean).join(' | ').replace(/\s+/g, ' ')

const toTemplateParam = (message: string, max: number) => flattenTemplateText(message).substring(0, max)

// Picks the approved template for a closed window: new-order alerts use the
// six-variable KAPSO_ORDER_TEMPLATE_NAME when it is set; everything else (and
// order alerts without it) use the one-variable KAPSO_TEMPLATE_NAME.
function fallbackTemplate({ text, templateParams, requireFullText }: Alert): { name: string; params: string[] } | undefined {
  const orderTemplate = process.env.KAPSO_ORDER_TEMPLATE_NAME
  if (templateParams && orderTemplate) return { name: orderTemplate, params: templateParams }
  const template = process.env.KAPSO_TEMPLATE_NAME
  if (!template) return
  const param = flattenTemplateText(text)
  if (requireFullText && param.length > TEMPLATE_PARAM_MAX) return
  return { name: template, params: [param.substring(0, TEMPLATE_PARAM_MAX)] }
}

// Sends free-form text, which WhatsApp only delivers while the recipient's
// 24-hour window is open (they messaged the business number in the last day).
// Outside it, falls back to an approved template (see fallbackTemplate).
async function sendKapsoOnce(to: string, alert: Alert): Promise<{ delivered: boolean; retryable: boolean }> {
  try {
    let res = await postMessage(to, { type: 'text', text: { body: alert.text.substring(0, TEXT_MAX) } })
    if (isWindowClosed(res)) {
      const template = fallbackTemplate(alert)
      if (!template) {
        console.error(
          `WhatsApp notification to ${maskNumber(to)} NOT sent. The 24-hour window is closed and no configured template fits. Send a message from that number to reopen the window.`,
        )
        return { delivered: false, retryable: false }
      }
      res = await postMessage(to, {
        type: 'template',
        template: {
          name: template.name,
          language: { code: 'ar' },
          components: [{ type: 'body', parameters: template.params.map((text) => ({ type: 'text', text })) }],
        },
      })
    }
    if (res.body.messages?.[0]?.id) {
      console.info(`WhatsApp (Kapso) notification sent to ${maskNumber(to)}`)
      return { delivered: true, retryable: false }
    }
    console.error(`Kapso error for ${maskNumber(to)}:`, res.status, res.body)
    // Bad credentials, billing blocks and rejected payloads never heal on
    // their own. In-flight conflicts, rate limits and server errors do.
    return { delivered: false, retryable: res.status === 409 || res.status === 429 || res.status >= 500 }
  } catch (err) {
    console.error('Kapso failed (network/DNS/timeout) — check the VPS can reach api.kapso.ai:', err)
    return { delivered: false, retryable: true }
  }
}

// Kapso rejects a send while another message to the same recipient is still
// in flight: serialize sends (the order notification and delivery updates can
// fire together) and retry transient failures so a notification can't be
// silently dropped.
let sendChain: Promise<unknown> = Promise.resolve()

async function deliverWithRetry(to: string, alert: Alert, attempts = 3): Promise<boolean> {
  for (let attempt = 1; ; attempt++) {
    const result = await sendKapsoOnce(to, alert)
    if (result.delivered) return true
    if (attempt >= attempts || !result.retryable) {
      console.error(`WhatsApp notification to ${maskNumber(to)} failed after ${attempt} attempts`)
      return false
    }
    await sleep(1500 * attempt)
  }
}

// Each recipient is delivered independently: one failing number never blocks
// the others.
async function deliverToAll(alert: Alert): Promise<boolean> {
  const missing = missingEnv()
  // Not configured is a permanent skip, not a failure to retry.
  if (missing.length) {
    console.error(
      'WhatsApp notification NOT sent — missing env var(s):',
      missing.join(', '),
      '— check the .env file on the server (docker compose exec app printenv | grep -E "KAPSO|WHATSAPP") and restart with `docker compose up -d` (a plain `restart` does NOT reload changed .env values).',
    )
    return false
  }
  let accepted = false
  for (const to of notifyNumbers()) {
    if (await deliverWithRetry(to, alert)) accepted = true
  }
  return accepted
}

// Contact requests must reach an owner in full before the form can be cleared.
export function sendWhatsAppNotification(notification: string | Alert): Promise<boolean> {
  const alert = typeof notification === 'string' ? { text: notification } : notification
  if (alert.requireFullText && alert.text.length > TEXT_MAX) return Promise.resolve(false)
  const run = sendChain.then(() => deliverToAll(alert))
  sendChain = run.catch(() => { /* keep the chain alive for future sends */ })
  return run
}

export function checkWhatsAppConfig(): void {
  const missing = missingEnv()
  if (missing.length) {
    console.error(
      `⚠️  WhatsApp notifications are NOT configured — order notifications will not be sent. Missing in .env: ${missing.join(', ')}.`,
    )
    return
  }
  console.info(`WhatsApp notifications: Kapso configured for ${notifyNumbers().map(maskNumber).join(', ')}`)
  if (!process.env.KAPSO_TEMPLATE_NAME) {
    console.error('⚠️  KAPSO_TEMPLATE_NAME is not set — notifications only arrive within 24 hours of the owner messaging the business number.')
  }
}

// Builds the new-order alert: the free-form text, plus the same details as the
// order template's variables. New orders have no courier yet.
export function buildOrderNotification(
  order: { id: number; total: number },
  user: { name_en: string; email: string } | undefined,
  items: { name_en: string; quantity: number; unit_price: number }[],
  shippingAddress?: string,
  deliveryBlock?: string | null,
): OrderNotification {
  const itemLines = items.map((i) => `${i.name_en} × ${i.quantity} (${Number(i.unit_price).toFixed(3)} KWD)`)
  const total = Number(order.total).toFixed(3)
  const text =
    `🛍️ طلب جديد #${order.id}\n` +
    `العميل: ${user?.name_en || 'غير معروف'}\n` +
    `الإيميل: ${user?.email || 'غير معروف'}\n` +
    `المبلغ: ${total} KWD\n` +
    `المنتجات:\n${itemLines.map((line) => `- ${line}`).join('\n') || '(بدون منتجات)'}\n` +
    `العنوان: ${shippingAddress || 'غير محدد'}` +
    (deliveryBlock ? `\n\n${deliveryBlock}` : '')

  const customer = user?.email ? `${user.name_en || 'غير معروف'} (${user.email})` : user?.name_en || 'غير معروف'
  const [id, amount, name, address, delivery] = [
    String(order.id), total, customer, shippingAddress || 'غير محدد', deliveryBlock || 'لم يُرسل للتوصيل بعد',
  ].map((param) => toTemplateParam(param, ORDER_PARAM_MAX))
  const products = toTemplateParam(itemLines.join(', ') || 'بدون منتجات', TEMPLATE_PARAM_MAX - [id, amount, name, address, delivery].join('').length)
  return { text, templateParams: [id, amount, name, products, address, delivery] }
}
