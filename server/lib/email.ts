import { Resend } from 'resend'

let _resend: Resend | null = null

function getResend(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    console.warn('RESEND_API_KEY not set — email sending disabled.')
    return null
  }
  if (!_resend) _resend = new Resend(apiKey)
  return _resend
}

export async function sendInvoiceEmail(to: string, invoice: { subject: string; url: string; locale: 'ar' | 'en' }) {
  const resend = getResend()
  if (!resend) return false
  const { subject, url, locale } = invoice
  const ar = locale === 'ar'
  const action = ar ? 'تحميل الفاتورة' : 'Download invoice'
  const help = ar ? 'إذا انتهت صلاحية الرابط، تواصل مع المتجر للحصول على رابط جديد.'
    : 'If this private link expires, contact the store for a new one.'
  try {
    const { data, error } = await resend.emails.send({
      from: 'Al Bahar Perfumes <no-reply@albaharperfumes.com>', to, subject,
      text: `${subject}\n${action}: ${url}\n${help}`,
      html: `<div lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}"><p>${subject}</p>
        <p><a href="${url.replaceAll('&', '&amp;')}">${action}</a></p><p>${help}</p></div>`,
    })
    return !error && !!data?.id
  } catch { return false }
}

/** Tells a customer abroad that the courier has the parcel. */
export async function sendShipmentEmail(to: string, { id, url, locale }: { id: number; url: string; locale: 'ar' | 'en' }) {
  const resend = getResend()
  if (!resend) return false
  const ar = locale === 'ar'
  const subject = ar ? `شحنّا طلبك ALB-${id}` : `We shipped your order ALB-${id}`
  const action = ar ? 'تتبّع الشحنة' : 'Track your parcel'
  try {
    const { data, error } = await resend.emails.send({
      from: 'Al Bahar Perfumes <no-reply@albaharperfumes.com>', to, subject, text: `${subject}
${action}: ${url}`,
      html: `<div lang="${locale}" dir="${ar ? 'rtl' : 'ltr'}"><p>${subject}</p><p><a href="${url.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}">${action}</a></p></div>`,
    })
    return !error && !!data?.id
  } catch { return false }
}

export async function sendPasswordResetEmail(to: string, token: string, nameEn: string): Promise<boolean> {
  const resend = getResend()
  if (!resend) return false

  const resetUrl = `${process.env.SERVER_URL || 'https://albaharperfumes.com'}/reset-password?token=${token}`
  try {
    const { data, error } = await resend.emails.send({
      from: 'Al Bahar Perfumes <no-reply@albaharperfumes.com>',
      to,
      subject: 'Reset Your Password — Al Bahar Perfumes',
      html: `<p>Hi ${nameEn},</p>
<p>You requested to reset your password. Click the link below to set a new password:</p>
<p><a href="${resetUrl}">${resetUrl}</a></p>
<p>This link expires in 1 hour. If you did not request this, ignore this email.</p>
<p>— Al Bahar Perfumes</p>`,
    })
    return !error && !!data?.id
  } catch (e) {
    console.error('Failed to send password reset email:', e)
    return false
  }
}
