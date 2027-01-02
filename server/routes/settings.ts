import { Router } from 'express'
import { getSettings, saveSettings, settingsPatch, shopSettings } from '../lib/settings.js'
import { requirePermission } from '../middleware/auth.js'

export const adminSettings = Router()
adminSettings.patch('/settings', requirePermission('edit_store_settings'), (req, res) => {
  const parsed = settingsPatch.safeParse(req.body)
  const data = parsed.success ? saveSettings(parsed.data, req.user!.id) : 400
  if (data === 400) return void res.status(400).json({ ok: false, error: 'Invalid store settings' })
  if (data === 409) return void res.status(409).json({ ok: false, error: parsed.data?.popularSearches ? 'Popular searches changed' : 'Delivery settings changed' })
  res.json({ ok: true, data })
})

export const settings = Router()
settings.get('/settings', (req, res) => {
  // Staff must see an unfinished text to complete it.
  const data = req.user?.permissions.includes('edit_store_settings') ? getSettings() : shopSettings()
  res.set('Cache-Control', 'no-store').json({ ok: true, data })
})
