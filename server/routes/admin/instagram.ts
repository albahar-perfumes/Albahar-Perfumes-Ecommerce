import { Router } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { getDb } from '../../db/index.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
// Saved under data/ (a mounted volume in Docker) so uploads survive a rebuild.
// The server serves /instagram from here first, then from the images bundled in server/public.
const INSTAGRAM_DIR = resolve(process.env.INSTAGRAM_DIR || join(__dirname, '..', '..', '..', 'data', 'instagram'))

// Feed tiles render at ~180-400px squares; keep JPEGs small to protect mobile data.
async function optimizeJpeg(buffer: Buffer): Promise<Buffer> {
  return sharp(buffer)
    .resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 72, mozjpeg: true })
    .toBuffer()
}

async function downloadFromMediaEndpoint(postId: string): Promise<string | null> {
  try {
    mkdirSync(INSTAGRAM_DIR, { recursive: true })
    const mediaUrl = `https://www.instagram.com/p/${postId}/media/?size=l`
    const res = await fetch(mediaUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)',
        'Referer': 'https://www.instagram.com/',
      },
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) return null
    const filename = `${postId}.jpg`
    const filePath = join(INSTAGRAM_DIR, filename)
    writeFileSync(filePath, await optimizeJpeg(Buffer.from(await res.arrayBuffer())))
    return `/instagram/${filename}`
  } catch {
    return null
  }
}

async function downloadImage(imageUrl: string, postId: string): Promise<string | null> {
  try {
    mkdirSync(INSTAGRAM_DIR, { recursive: true })
    const imgRes = await fetch(imageUrl, {
      headers: {
        'Accept': 'image/avif,image/webp,image/apng,image*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': 'https://www.instagram.com/',
      },
      signal: AbortSignal.timeout(20000),
    })
    if (!imgRes.ok) return null
    const contentType = imgRes.headers.get('content-type') || ''
    const ext = contentType.includes('png') ? 'png' : 'jpg'
    const filename = `${postId}.${ext}`
    const filePath = join(INSTAGRAM_DIR, filename)
    const raw = Buffer.from(await imgRes.arrayBuffer())
    if (ext === 'jpg') {
      writeFileSync(filePath, await optimizeJpeg(raw))
    } else {
      writeFileSync(filePath, raw)
    }
    return `/instagram/${filename}`
  } catch {
    return null
  }
}

function extractPostId(postUrl: string): string | null {
  const match = postUrl.match(/\/p\/([^/?#]+)/)
  return match?.[1] || null
}

function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x200e;/g, '')
    .replace(/&#x200f;/g, '')
    .replace(/\u200e/g, '')
    .replace(/\u200f/g, '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
}

function cleanCaption(raw: string | null): string | null {
  if (!raw) return null
  const decoded = decodeEntities(raw)
  const colonQuoteIdx = decoded.indexOf(': "')
  if (colonQuoteIdx === -1) return null
  let caption = decoded.slice(colonQuoteIdx + 3)
  caption = caption.replace(/"[.\s\u200e\u200f]*$/, '')
  caption = caption.trim()
  if (!caption) return null
  return caption.length > 150 ? caption.slice(0, 150) + '\u2026' : caption
}

async function fetchInstagramThumbnail(postUrl: string): Promise<{ thumbnail: string | null; caption: string | null }> {
  try {
    const postId = extractPostId(postUrl)
    if (!postId) return { thumbnail: null, caption: null }

    const mediaPath = await downloadFromMediaEndpoint(postId)
    if (mediaPath) {
      const res = await fetch(postUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
        },
        signal: AbortSignal.timeout(10000),
      })
      if (!res.ok) return { thumbnail: mediaPath, caption: null }
      const html = await res.text()
      const ogDesc = html.match(/<meta property="og:description" content="([^"]+)"/)
      return { thumbnail: mediaPath, caption: cleanCaption(ogDesc?.[1] || null) }
    }

    const res = await fetch(postUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      },
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return { thumbnail: null, caption: null }
    const html = await res.text()
    const ogImage = html.match(/<meta property="og:image" content="([^"]+)"/)
    const ogImage2 = html.match(/<meta name="og:image" content="([^"]+)"/)
    const imageUrl = ogImage?.[1] || ogImage2?.[1]
    const ogDesc = html.match(/<meta property="og:description" content="([^"]+)"/)
    const caption = cleanCaption(ogDesc?.[1] || null)

    if (imageUrl) {
      const cdnPath = await downloadImage(imageUrl, postId)
      if (cdnPath) return { thumbnail: cdnPath, caption }
      return { thumbnail: imageUrl, caption }
    }

    return { thumbnail: null, caption }
  } catch {
    return { thumbnail: null, caption: null }
  }
}

const router = Router()
const manageContent = requirePermission('manage_pages_and_content')

router.get('/instagram/posts', manageContent, (_req, res) => {
  try {
    const db = getDb()
    const rows = db.prepare(
      'SELECT id, post_url, thumbnail_url, caption, permalink, display_order, created_at FROM instagram_posts ORDER BY display_order ASC, id ASC LIMIT 12',
    ).all()
    res.json({ ok: true, data: rows })
  } catch (e: unknown) {
    console.error('Admin instagram list error:', e)
    res.status(500).json({ ok: false, error: 'Failed to load Instagram posts' })
  }
})

router.post('/instagram/posts', manageContent, async (req, res) => {
  try {
    const { urls } = req.body as { urls?: string[] }
    if (!urls || !Array.isArray(urls) || urls.length === 0) {
      res.status(400).json({ ok: false, error: 'Provide an array of Instagram post URLs' })
      return
    }
    if (urls.length > 12) {
      res.status(400).json({ ok: false, error: 'Maximum 12 posts allowed' })
      return
    }

    const db = getDb()
    const errors: string[] = []
    const existsStmt = db.prepare('SELECT id FROM instagram_posts WHERE post_url = ?')
    const deleteStmt = db.prepare('DELETE FROM instagram_posts WHERE id = ?')
    const insertStmt = db.prepare(
      'INSERT INTO instagram_posts (post_url, thumbnail_url, caption, permalink, display_order) VALUES (?, ?, ?, ?, ?)',
    )

    for (const url of urls) {
      try {
        const existing = existsStmt.get(url) as { id: number } | undefined
        if (existing) {
          deleteStmt.run(existing.id)
        }
        const { thumbnail, caption } = await fetchInstagramThumbnail(url)
        insertStmt.run(url, thumbnail, caption, url, 0)
      } catch (e: unknown) {
        errors.push(`Error fetching ${url}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }

    db.exec(`
      DELETE FROM instagram_posts WHERE id NOT IN (
        SELECT id FROM instagram_posts ORDER BY id DESC LIMIT 12
      )
    `)

    const renumber = db.prepare('UPDATE instagram_posts SET display_order = ? WHERE id = ?')
    const all = db.prepare('SELECT id FROM instagram_posts ORDER BY id DESC').all() as { id: number }[]
    for (let i = 0; i < all.length; i++) {
      renumber.run(i, all[i].id)
    }

    const saved = db.prepare(
      'SELECT id, post_url, thumbnail_url, caption, permalink, display_order, created_at FROM instagram_posts ORDER BY display_order ASC, id ASC LIMIT 12',
    ).all()

    res.json({ ok: true, data: { posts: saved, errors: errors.length > 0 ? errors : undefined } })
  } catch (e: unknown) {
    console.error('Admin instagram save error:', e)
    res.status(500).json({ ok: false, error: 'Failed to save Instagram posts' })
  }
})

router.patch('/instagram/posts/:id', manageContent, async (req, res) => {
  try {
    const { thumbnail_url } = req.body as { thumbnail_url?: string | null }
    const db = getDb()
    const post = db.prepare('SELECT id, post_url FROM instagram_posts WHERE id = ?').get(Number(req.params.id)) as { id: number; post_url: string } | undefined
    if (!post) {
      res.status(404).json({ ok: false, error: 'Post not found' })
      return
    }

    let finalUrl: string | null = null
    if (thumbnail_url) {
      const postId = extractPostId(post.post_url) || `post-${post.id}`
      finalUrl = await downloadImage(thumbnail_url, postId)
    }

    db.prepare('UPDATE instagram_posts SET thumbnail_url = ? WHERE id = ?').run(finalUrl, Number(req.params.id))
    const updated = db.prepare(
      'SELECT id, post_url, thumbnail_url, caption, permalink, display_order, created_at FROM instagram_posts WHERE id = ?',
    ).get(Number(req.params.id))
    res.json({ ok: true, data: updated })
  } catch (e: unknown) {
    console.error('Admin instagram update error:', e)
    res.status(500).json({ ok: false, error: 'Failed to update post' })
  }
})

router.delete('/instagram/posts/:id', manageContent, (req, res) => {
  try {
    const db = getDb()
    const result = db.prepare('DELETE FROM instagram_posts WHERE id = ?').run(Number(req.params.id))
    if (result.changes === 0) {
      res.status(404).json({ ok: false, error: 'Post not found' })
      return
    }
    res.json({ ok: true })
  } catch (e: unknown) {
    console.error('Admin instagram delete error:', e)
    res.status(500).json({ ok: false, error: 'Failed to delete post' })
  }
})

export default router
