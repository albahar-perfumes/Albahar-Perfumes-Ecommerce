import { Router } from 'express'
import { getSettings, saveSettings, settingsPatch } from '../lib/settings.js'
import { requirePermission } from '../middleware/auth.js'

export const adminSettings = Router()
adminSettings.patch('/settings', requirePermission('edit_store_settings'), (req, res) => {
  const parsed = settingsPatch.safeParse(req.body)
  const data = parsed.success && saveSettings(parsed.data, req.user!.id)
  if (!data) return void res.status(400).json({ ok: false, error: 'Invalid store settings' })
  res.json({ ok: true, data })
})

export const settings = Router()
settings.get('/settings', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ ok: true, data: getSettings() })
})
