import { randomUUID } from 'node:crypto'
import { existsSync, rmSync } from 'node:fs'
import { readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { RequestHandler } from 'express'
import multer from 'multer'
import sharp from 'sharp'
import { UPLOAD_DIR } from '../routes/admin/upload.js'
import { coverLimit } from './library.js'

const coverName = /^book-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$/
const formats = new Set(['jpeg', 'png', 'webp'])
const leftoverAge = 24 * 60 * 60 * 1000
const multipart = multer({ limits: { files: 1, fields: 0, fileSize: coverLimit } }).single('file')

export function coverExists(name: string) {
  return coverName.test(name) && existsSync(join(UPLOAD_DIR, name))
}

async function decode(bytes: Buffer) {
  try {
    const image = sharp(bytes, { limitInputPixels: 32_000_000 })
    const { format, pages } = await image.metadata()
    if (!formats.has(format ?? '') || (pages ?? 1) !== 1) return null
    return await image.rotate().resize({ width: 1200, withoutEnlargement: true }).webp({ quality: 85 }).toBuffer()
  } catch {
    return null
  }
}

// Replaced covers, and covers whose book was never saved, stay for a day. Another editor may still be using one.
async function removeLeftovers(covers: () => string[]) {
  try {
    const files = (await readdir(UPLOAD_DIR)).filter(name => coverName.test(name))
    for (const name of files) {
      const { mtimeMs } = await stat(join(UPLOAD_DIR, name))
      // Nothing may wait between this check and the removal. A save could start using the cover in between.
      if (Date.now() - mtimeMs > leftoverAge && !covers().includes(name)) rmSync(join(UPLOAD_DIR, name), { force: true })
    }
  } catch (error) {
    console.error('Could not clean the book covers', error)
  }
}

/** Stores one image for a book that is saved afterwards. `covers` must list every cover in use. */
export function receiveCover(covers: () => string[]): RequestHandler {
  return async (req, res) => {
    const failure = await new Promise<unknown>(done => { multipart(req, res, done) })
    if (failure instanceof multer.MulterError && failure.code === 'LIMIT_FILE_SIZE') {
      return void res.status(413).json({ ok: false, error: 'File too large' })
    }
    if (failure || !req.file) return void res.status(422).json({ ok: false, error: 'Invalid upload' })
    const image = await decode(req.file.buffer)
    if (!image) return void res.status(415).json({ ok: false, error: 'Not a supported image' })
    await removeLeftovers(covers)
    const name = `book-${randomUUID()}.webp`
    await writeFile(join(UPLOAD_DIR, name), image)
    res.set('Cache-Control', 'private, no-store').json({ ok: true, data: name })
  }
}
