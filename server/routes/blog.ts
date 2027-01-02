import { Router } from 'express'
import { getDb } from '../db/index.js'

const router = Router()

type PostSummary = Record<'slug' | 'title_ar' | 'title_en' | 'excerpt_ar' | 'excerpt_en', string>

export function publishedPosts() {
  return getDb().prepare<[], PostSummary>(`
    SELECT id, title_ar, title_en, slug,
      COALESCE(NULLIF(excerpt_ar, ''), substr(body_ar, 1, 200)) AS excerpt_ar,
      COALESCE(NULLIF(excerpt_en, ''), substr(body_en, 1, 200)) AS excerpt_en,
      image_url, published, created_at, updated_at
    FROM blog_posts WHERE published = 1 ORDER BY created_at DESC LIMIT 20
  `).all()
}

router.get('/blog', (_req, res) => {
  res.json({ ok: true, data: publishedPosts() })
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
