import { Router } from 'express'
import { getDb } from '../db/index.js'

const router = Router()

router.get('/blog', (_req, res) => {
  const db = getDb()
  const posts = db.prepare(
    'SELECT id, title_ar, title_en, slug, excerpt_ar, excerpt_en, image_url, published, created_at, updated_at FROM blog_posts WHERE published = 1 ORDER BY created_at DESC LIMIT 20'
  ).all()
  res.json({ ok: true, data: posts })
})

router.get('/blog/:slug', (req, res) => {
  const db = getDb()
  const post = db.prepare('SELECT * FROM blog_posts WHERE slug = ? AND published = 1').get(req.params.slug)
  if (!post) {
    res.status(404).json({ ok: false, error: 'Post not found' })
    return
  }
  res.json({ ok: true, data: post })
})

export default router
