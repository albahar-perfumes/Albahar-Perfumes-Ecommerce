import { Router } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import { getDb } from '../../db/index.js'

const router = Router()
const manageContent = requirePermission('manage_pages_and_content')

router.get('/blog', manageContent, (_req, res) => {
  const db = getDb()
  const posts = db.prepare('SELECT * FROM blog_posts ORDER BY created_at DESC').all()
  res.json({ ok: true, data: posts })
})

router.post('/blog', manageContent, (req, res) => {
  const db = getDb()
  const { title_ar, title_en, excerpt_ar, excerpt_en, body_ar, body_en, image_url, meta_title_ar, meta_title_en, meta_description_ar, meta_description_en, published } = req.body
  if (!title_ar || !title_en || !body_ar || !body_en) {
    res.status(400).json({ ok: false, error: 'Title and body in both languages are required' })
    return
  }
  const slug = title_en.toLowerCase()
    .replace(/[-–—|/\\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  try {
    const result = db.prepare(
      'INSERT INTO blog_posts (title_ar, title_en, slug, excerpt_ar, excerpt_en, body_ar, body_en, image_url, meta_title_ar, meta_title_en, meta_description_ar, meta_description_en, published) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(title_ar, title_en, slug, excerpt_ar || null, excerpt_en || null, body_ar, body_en, image_url || null, meta_title_ar || null, meta_title_en || null, meta_description_ar || null, meta_description_en || null, published ? 1 : 0)
    const post = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(result.lastInsertRowid)
    res.status(201).json({ ok: true, data: post })
  } catch {
    res.status(400).json({ ok: false, error: 'Failed to create post. Check for duplicate slug.' })
  }
})

router.put('/blog/:id', manageContent, (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(Number(req.params.id))
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Post not found' })
    return
  }
  const body = req.body
  const fields = ['title_ar', 'title_en', 'excerpt_ar', 'excerpt_en', 'body_ar', 'body_en', 'image_url', 'meta_title_ar', 'meta_title_en', 'meta_description_ar', 'meta_description_en', 'published']
  const updates = fields.filter((f) => body[f] !== undefined)
  if (updates.length === 0) {
    res.status(400).json({ ok: false, error: 'No fields to update' })
    return
  }
  const setClause = updates.map((f) => `${f} = ?`).join(', ')
  const values = updates.map((f) => {
    if (f === 'published') return body[f] ? 1 : 0
    return body[f]
  })
  const sql = `UPDATE blog_posts SET ${setClause}, updated_at = datetime('now') WHERE id = ?`
  values.push(Number(req.params.id))
  db.prepare(sql).run(...values)
  const post = db.prepare('SELECT * FROM blog_posts WHERE id = ?').get(Number(req.params.id))
  res.json({ ok: true, data: post })
})

router.delete('/blog/:id', manageContent, (req, res) => {
  const db = getDb()
  const existing = db.prepare('SELECT id FROM blog_posts WHERE id = ?').get(Number(req.params.id))
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Post not found' })
    return
  }
  db.prepare('DELETE FROM blog_posts WHERE id = ?').run(Number(req.params.id))
  res.json({ ok: true, data: null })
})

export default router
