import { Router } from 'express'
import { sendWhatsAppNotification } from '../lib/whatsapp.js'
import { contactFormSchema } from '../src/lib/schemas.js'

const router = Router()

router.post('/contact', async (req, res) => {
  const result = contactFormSchema.safeParse(req.body)
  if (!result.success) {
    const first = result.error.issues?.[0]
    res.status(422).json({ ok: false, error: first?.message || 'Invalid input' })
    return
  }

  const { name, email, phone, subject, message } = result.data

  const text =
    `📩 رسالة جديدة من الموقع\n` +
    `الاسم: ${name}\n` +
    `الإيميل: ${email}\n` +
    `الهاتف: ${phone || 'غير محدد'}\n` +
    `الموضوع: ${subject}\n` +
    `الرسالة: ${message}`
  const accepted = await sendWhatsAppNotification({ text, requireFullText: true })

  if (!accepted) {
    res.status(503).json({ ok: false, error: 'Failed to send message' })
    return
  }
  res.json({ ok: true })
})

export default router
