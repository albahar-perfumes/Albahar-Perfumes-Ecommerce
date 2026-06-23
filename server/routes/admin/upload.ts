import { Router } from 'express'
import multer from 'multer'
import { randomUUID } from 'node:crypto'
import { join, dirname, resolve } from 'node:path'
import { unlink } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

const __dirname = dirname(fileURLToPath(import.meta.url))

const UPLOAD_DIR = resolve(process.env.UPLOAD_DIR || join(__dirname, '..', '..', '..', 'data', 'imgs'))
const MAX_FILE_SIZE = Number(process.env.UPLOAD_MAX_FILE_SIZE) || 5 * 1024 * 1024
const MAX_FILE_COUNT = Number(process.env.UPLOAD_MAX_FILE_COUNT) || 10

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => {
      const ext = file.originalname.split('.').pop() || 'jpg'
      cb(null, `${randomUUID()}.${ext}`)
    },
  }),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true)
    } else {
      cb(new Error('Only image files are allowed'))
    }
  },
})

const router = Router()

router.post('/upload', upload.array('images', MAX_FILE_COUNT), async (req, res) => {
  const files = req.files as Express.Multer.File[]
  if (!files || files.length === 0) {
    res.status(400).json({ ok: false, error: 'No files uploaded' })
    return
  }

  const filenames: string[] = []

  for (const file of files) {
    const webpName = file.filename.replace(/\.[^.]+$/, '.webp')
    const webpPath = join(UPLOAD_DIR, webpName)

    try {
      const sharp = require('sharp')
      await sharp(file.path)
        .webp({ quality: 85 })
        .toFile(webpPath)

      await unlink(file.path)

      filenames.push(webpName)
    } catch (err) {
      console.error('WebP conversion failed for', file.filename, err)
      filenames.push(file.filename)
    }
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
