import { Router } from 'express'
import { getSettings, saveSettings, settingsPatch, shopSettings } from '../lib/settings.js'
import { requirePermission } from '../middleware/auth.js'

export const adminSettings = Router()
adminSettings.patch('/settings', requirePermission('edit_store_settings'), (req, res) => {
  const parsed = settingsPatch.safeParse(req.body)
  const data = parsed.success ? saveSettings(parsed.data, req.user!.id) : 400
  if (typeof data === 'number') return void res.status(data).json({ ok: false, error: data === 409 ? 'Popular searches changed' : 'Invalid store settings' })
  res.json({ ok: true, data })
})

export const settings = Router()
settings.get('/settings', (req, res) => {
  // Staff must see an unfinished text to complete it.
  const data = req.user?.permissions.includes('edit_store_settings') ? getSettings() : shopSettings()
  res.set('Cache-Control', 'no-store').json({ ok: true, data })
})
