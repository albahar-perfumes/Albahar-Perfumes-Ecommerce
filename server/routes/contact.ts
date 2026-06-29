import { Router } from 'express'
import { sendWhatsAppNotification } from '../lib/whatsapp.js'
import { contactFormSchema } from '../src/lib/schemas.js'

const router = Router()

router.post('/contact', (req, res) => {
  const result = contactFormSchema.safeParse(req.body)
  if (!result.success) {
    const first = result.error.issues?.[0]
    res.status(422).json({ ok: false, error: first?.message || 'Invalid input' })
    return
  }

  const { name, email, phone, subject, message } = result.data

  void sendWhatsAppNotification(
    `📩 رسالة جديدة من الموقع\n` +
    `الاسم: ${name}\n` +
    `الإيميل: ${email}\n` +
    `الهاتف: ${phone || 'غير محدد'}\n` +
    `الموضوع: ${subject}\n` +
    `الرسالة: ${message}`
  )

  res.json({ ok: true })
})

export default router
