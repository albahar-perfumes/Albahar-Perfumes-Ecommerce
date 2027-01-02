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
    const insert = db.prepare(`INSERT INTO blog_posts (title_ar, title_en, slug, excerpt_ar, excerpt_en, body_ar, body_en, image_url, meta_title_ar, meta_title_en, meta_description_ar, meta_description_en, published)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ${slug ? '' : 'ON CONFLICT(slug) DO NOTHING'} RETURNING *`)
    const save = (candidate: string) => insert.get(
      title_ar, title_en, candidate, excerpt_ar || null, excerpt_en || null, body_ar, body_en, image_url || null,
      meta_title_ar || null, meta_title_en || null, meta_description_ar || null, meta_description_en || null, published ? 1 : 0,
    )
    // Only generated links can retry. Duplicate title slugs still fail the insert.
    const base = slug || `post-${crypto.randomUUID()}`
    let post = save(base)
    for (let suffix = 1; !post; suffix++) post = save(`${base}-${suffix}`)
    res.status(201).json({ ok: true, data: post })
  } catch {
    res.status(400).json({ ok: false, error: 'Failed to create post. Check for duplicate slug.' })
  }
})

router.put('/blog/:id', manageContent, (req, res) => {
  const db = getDb()
  const id = Number(req.params.id)
  const body = req.body
  if (typeof body?.updated_at !== 'string' || !body.updated_at) {
    res.status(400).json({ ok: false, error: 'Post version required' })
    return
  }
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
  // Advance the version even when two saves share a clock tick.
  const post = db.prepare(`UPDATE blog_posts SET ${setClause},
    updated_at = max(strftime('%Y-%m-%d %H:%M:%f', 'now'), strftime('%Y-%m-%d %H:%M:%f', updated_at, '+0.001 seconds'))
    WHERE id = ? AND updated_at = ? RETURNING *`).get(...values, id, body.updated_at)
  if (!post) {
    const exists = db.prepare('SELECT id FROM blog_posts WHERE id = ?').get(id)
    res.status(exists ? 409 : 404).json({ ok: false, error: exists ? 'Post changed' : 'Post not found' })
    return
  }
  res.json({ ok: true, data: post })
})

router.delete('/blog/:id', manageContent, (req, res) => {
  const db = getDb()
  const id = Number(req.params.id)
  const version = req.body?.updated_at
  if (typeof version !== 'string' || !version) {
    res.status(400).json({ ok: false, error: 'Post version required' })
    return
  }
  const removed = db.prepare('DELETE FROM blog_posts WHERE id = ? AND updated_at = ?').run(id, version)
  if (!removed.changes) {
    const exists = db.prepare('SELECT id FROM blog_posts WHERE id = ?').get(id)
    res.status(exists ? 409 : 404).json({ ok: false, error: exists ? 'Post changed' : 'Post not found' })
    return
  }
  res.json({ ok: true, data: null })
})

export default router
