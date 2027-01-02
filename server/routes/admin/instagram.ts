import { Router } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import { randomUUID } from 'node:crypto'
import { existsSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { getDb } from '../../db/index.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
// Saved under data/ (a mounted volume in Docker) so uploads survive a rebuild.
// The server serves /instagram from here first, then from the images bundled in server/public.
const INSTAGRAM_DIR = resolve(process.env.INSTAGRAM_DIR || join(__dirname, '..', '..', '..', 'data', 'instagram'))

// Feed tiles render at ~180-400px squares; keep JPEGs small to protect mobile data.
async function prepareImage(postId: string, buffer: Buffer, png = false) {
  const image = sharp(buffer)
  const bytes = png ? await image.png().toBuffer() : await image
    .resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 72, mozjpeg: true })
    .toBuffer()
  return { postId, bytes, ext: png ? 'png' : 'jpg' }
}

type Photo = Awaited<ReturnType<typeof prepareImage>>

function savePhoto(photo: Photo | null, persist: (url: string | null) => void) {
  if (!photo) return persist(null)
  mkdirSync(INSTAGRAM_DIR, { recursive: true })
  // Never overwrite the photo that the feed still references if SQLite rejects the save.
  let filename = `${photo.postId}.${photo.ext}`
  if (existsSync(join(INSTAGRAM_DIR, filename))) filename = `${photo.postId}-${randomUUID()}.${photo.ext}`
  const filePath = join(INSTAGRAM_DIR, filename)
  try {
    writeFileSync(filePath, photo.bytes, { flag: 'wx' })
    persist(`/instagram/${filename}`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') rmSync(filePath, { force: true })
    throw error
  }
}

async function downloadFromMediaEndpoint(postId: string) {
  try {
    const mediaUrl = `https://www.instagram.com/p/${postId}/media/?size=l`
    const res = await fetch(mediaUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)',
        'Referer': 'https://www.instagram.com/',
      },
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) return null
    return await prepareImage(postId, Buffer.from(await res.arrayBuffer()))
  } catch {
    return null
  }
}

async function downloadImage(imageUrl: string, postId: string) {
  try {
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
    return await prepareImage(postId, Buffer.from(await imgRes.arrayBuffer()), contentType.includes('png'))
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

async function fetchInstagramThumbnail(postUrl: string) {
  const postId = extractPostId(postUrl)
  if (!postId) throw new Error('Invalid Instagram post URL')

  let thumbnail = await downloadFromMediaEndpoint(postId)
  try {
    const res = await fetch(postUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      },
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return { thumbnail, caption: null, pageFailed: true }
    const html = await res.text()
    if (!thumbnail) {
      const imageUrl = html.match(/<meta (?:property|name)="og:image" content="([^"]+)"/)?.[1]
      if (imageUrl) thumbnail = await downloadImage(decodeEntities(imageUrl), postId)
    }
    const ogDesc = html.match(/<meta property="og:description" content="([^"]+)"/)
    return { thumbnail, caption: cleanCaption(ogDesc?.[1] || null), pageFailed: false }
  } catch {
    return { thumbnail, caption: null, pageFailed: true }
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
    const savedUrls = db.prepare('SELECT post_url FROM instagram_posts').pluck()
    function hasAlternateUrl(url: string) {
      const postId = extractPostId(url)
      if (!postId) return false
      const saved = savedUrls.all() as string[]
      // Exact links still refresh the saved post.
      return !saved.includes(url) && saved.some(link => extractPostId(link) === postId)
    }

    const existingStmt = db.prepare('SELECT caption FROM instagram_posts WHERE post_url = ?')
    const insertStmt = db.prepare(
      'INSERT OR REPLACE INTO instagram_posts (post_url, thumbnail_url, caption, permalink, display_order) VALUES (?, ?, ?, ?, ?)',
    )

    for (const url of urls) {
      try {
        if (hasAlternateUrl(url)) continue
        const { thumbnail, caption, pageFailed } = await fetchInstagramThumbnail(url)
        // Another request may have saved this post during the download.
        if (hasAlternateUrl(url)) continue
        const existing = existingStmt.get(url) as { caption: string | null } | undefined
        if (!thumbnail) {
          errors.push(`Failed to download the image for ${url}`)
          // A new post without a photo can still be completed manually.
          if (existing) continue
        } else if (pageFailed) {
          errors.push(`Failed to fetch the caption for ${url}`)
        }
        savePhoto(thumbnail, path => insertStmt.run(url, path, caption ?? existing?.caption ?? null, url, 0))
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

    let photo: Photo | null = null
    if (thumbnail_url !== null) {
      if (typeof thumbnail_url !== 'string' || !thumbnail_url.trim()) {
        res.status(400).json({ ok: false, error: 'Provide an image URL or null' })
        return
      }
      const postId = extractPostId(post.post_url) || `post-${post.id}`
      photo = await downloadImage(thumbnail_url, postId)
      if (!photo) {
        res.status(422).json({ ok: false, error: 'Failed to download the image' })
        return
      }
    }

    savePhoto(photo, path => {
      const result = db.prepare('UPDATE instagram_posts SET thumbnail_url = ? WHERE id = ?').run(path, post.id)
      if (!result.changes) throw new Error('Post no longer exists')
    })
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
