import { Router } from 'express'
import { sendWhatsAppNotification } from '../lib/whatsapp.js'

const router = Router()

router.post('/contact', (req, res) => {
  const { name, email, phone, subject, message } = req.body as {
    name?: string
    email?: string
    phone?: string
    subject?: string
    message?: string
  }

  if (!name || !email || !subject || !message) {
    res.status(400).json({ ok: false, error: 'Name, email, subject, and message are required' })
    return
  }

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
