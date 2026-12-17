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
