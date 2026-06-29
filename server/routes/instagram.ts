import { Router } from 'express'
import { getDb } from '../db/index.js'

const router = Router()

router.get('/posts', (_req, res) => {
  try {
    const db = getDb()
    const rows = db.prepare(
      'SELECT id, post_url, thumbnail_url, caption, permalink, display_order, created_at FROM instagram_posts ORDER BY display_order ASC, id ASC LIMIT 12',
    ).all() as Array<{
      id: number
      post_url: string
      thumbnail_url: string | null
      caption: string | null
      permalink: string
      display_order: number
      created_at: string
    }>
    res.set('Cache-Control', 'public, max-age=60')
    res.json({ ok: true, data: rows })
  } catch (e: unknown) {
    console.error('Instagram list error:', e)
    res.status(500).json({ ok: false, error: 'Failed to load Instagram feed' })
  }
})

export default router
