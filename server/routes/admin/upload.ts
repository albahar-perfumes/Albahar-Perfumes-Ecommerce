import { Router } from 'express'
import { requirePermission } from '../../middleware/auth.js'
import multer from 'multer'
import { randomUUID } from 'node:crypto'
import { join, dirname, resolve } from 'node:path'
import { unlink, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

const __dirname = dirname(fileURLToPath(import.meta.url))

export const UPLOAD_DIR = resolve(process.env.UPLOAD_DIR || join(__dirname, '..', '..', '..', 'data', 'imgs'))
const MAX_FILE_SIZE = Number(process.env.UPLOAD_MAX_FILE_SIZE) || 5 * 1024 * 1024
const MAX_FILE_COUNT = Number(process.env.UPLOAD_MAX_FILE_COUNT) || 10

const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif'])

const MAGIC_BYTES: Record<string, number[]> = {
  jpg: [0xff, 0xd8, 0xff],
  jpeg: [0xff, 0xd8, 0xff],
  png: [0x89, 0x50, 0x4e, 0x47],
  webp: [0x52, 0x49, 0x46, 0x46],
  gif: [0x47, 0x49, 0x46, 0x38],
}

function validateMagicBytes(buf: Buffer, ext: string): boolean {
  const header = MAGIC_BYTES[ext]
  return !!header && header.every((b, i) => buf[i] === b)
}

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => {
      const parts = file.originalname.split('.')
      const ext = parts.length > 1 ? parts.pop()!.toLowerCase() : ''
      cb(null, ALLOWED_EXTENSIONS.has(ext) ? `${randomUUID()}.${ext}` : `${randomUUID()}.jpg`)
    },
  }),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    const parts = file.originalname.split('.')
    const ext = parts.length > 1 ? parts.pop()!.toLowerCase() : ''
    if (file.mimetype.startsWith('image/') && ALLOWED_EXTENSIONS.has(ext)) {
      cb(null, true)
    } else {
      cb(new Error('Only image files (jpg, jpeg, png, webp, gif) are allowed'))
    }
  },
})

const router = Router()

router.post('/upload', requirePermission('edit_products_and_stock'), upload.array('images', MAX_FILE_COUNT), async (req, res) => {
  const files = req.files as Express.Multer.File[]
  if (!files || files.length === 0) {
    res.status(400).json({ ok: false, error: 'No files uploaded' })
    return
  }

  const filenames: string[] = []

  for (const file of files) {
    const webpName = `${randomUUID()}.webp`
    const webpPath = join(UPLOAD_DIR, webpName)

    try {
      const ext = file.filename.split('.').pop()?.toLowerCase() || ''
      // Decode the size-limited input in memory so Windows can remove it even
      // when the image library caches open files.
      const bytes = await readFile(file.path)
      if (!validateMagicBytes(bytes, ext)) continue
      const sharp = require('sharp')
      await sharp(bytes)
        // Phones store some photos sideways with a tag that says how to turn them. The conversion drops the tag.
        .rotate()
        .webp({ quality: 85 })
        .toFile(webpPath)
      filenames.push(webpName)
    } catch (err) {
      console.error('WebP conversion failed for', file.filename, err)
      await unlink(webpPath).catch(() => {})
    } finally {
      await unlink(file.path).catch(() => {})
    }
  }

  if (!filenames.length) {
    res.status(422).json({ ok: false, error: 'No images could be processed' })
    return
  }
  res.json({ ok: true, data: filenames })
})

router.use((err: Error, _req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({ ok: false, error: 'File too large (max 5MB)' })
      return
    }
    res.status(400).json({ ok: false, error: err.message })
    return
  }
  if (err.message === 'Only image files are allowed') {
    res.status(400).json({ ok: false, error: 'Only image files are allowed' })
    return
  }
  next(err)
})

export default router
