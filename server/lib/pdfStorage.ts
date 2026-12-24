import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import type { Request, RequestHandler } from 'express'
import multer from 'multer'
import { hasPdfEnding, pdfLimit, pdfTailLength } from './productDocuments.js'

const documentsDir = resolve(process.env.DOCUMENTS_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'documents'))

export type StoredPdf = { key: string; size: number }

class NotPdf extends Error {}

// Makes the new file name survive a power cut. Windows cannot sync a directory.
async function syncDirectory() {
  if (process.platform === 'win32') return
  const directory = await open(documentsDir)
  await directory.sync().finally(() => directory.close())
}

async function readText(path: string, position: number, length: number) {
  const file = await open(path)
  const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, position).finally(() => file.close())
  return buffer.toString('latin1', 0, bytesRead)
}

async function storePdf(stream: Readable): Promise<StoredPdf> {
  const key = `${randomUUID()}.pdf`
  const partial = join(documentsDir, `${key}.part`)
  try {
    await mkdir(documentsDir, { recursive: true })
    const output = createWriteStream(partial, { flush: true })
    await pipeline(stream, output)
    const size = output.bytesWritten
    if (await readText(partial, 0, 5) !== '%PDF-') throw new NotPdf()
    if (!hasPdfEnding(await readText(partial, Math.max(0, size - pdfTailLength), pdfTailLength))) throw new NotPdf()
    await rename(partial, join(documentsDir, key))
    await syncDirectory()
    return { key, size }
  } catch (error) {
    await Promise.all([partial, join(documentsDir, key)].map(path => rm(path, { force: true })))
    throw error
  }
}

/** The database no longer points at this file, so a failed removal must not fail the request. */
export async function removePdf(key: string) {
  await rm(join(documentsDir, key), { force: true })
    .catch(error => console.error('Could not remove document file', key, error))
}

const storedName = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.pdf(\.part)?$/
const leftoverAge = 24 * 60 * 60 * 1000

// A crash can leave a partial file, or a finished one that no record uses. No upload
// takes a day, so an older file cannot belong to one that another process is saving.
async function removeLeftovers(storedKeys: () => string[]) {
  try {
    await mkdir(documentsDir, { recursive: true })
    const files = (await readdir(documentsDir)).filter(name => storedName.test(name))
    const used = new Set(storedKeys())
    for (const name of files) {
      if (used.has(name)) continue
      const { mtimeMs } = await stat(join(documentsDir, name))
      if (Date.now() - mtimeMs > leftoverAge) await removePdf(name)
    }
  } catch (error) {
    console.error('Could not clean the documents folder', error)
  }
}

// Multer can report an aborted request while its file is still being written.
// Keep the write here so the request can wait for it and clean up.
const writes = new WeakMap<Request, Promise<StoredPdf>>()
const multipart = multer({
  storage: {
    _handleFile(req, file, done) {
      const write = storePdf(file.stream)
      writes.set(req, write)
      write.then(() => done(null, {}), done)
    },
    _removeFile(_req, _file, done) { done(null) },
  },
  // Busboy reports a file of exactly the limit as too large.
  limits: { files: 1, fileSize: pdfLimit + 1, fields: 5, fieldSize: 4096 },
}).single('file')

type Saved = { data: unknown; replaced?: string } | { status: number; error: string }

/**
 * Stores one uploaded PDF, then calls `save` to point a record at it.
 * The new file is removed unless `save` succeeds. The replaced file is removed only after it does.
 * `storedKeys` must list every file in use, because each upload removes others that are over a day old.
 */
export function receivePdf(storedKeys: () => string[], save: (req: Request, pdf: StoredPdf) => Saved): RequestHandler {
  return async (req, res) => {
    await removeLeftovers(storedKeys)
    const failure = await new Promise<unknown>(done => { multipart(req, res, done) })
    const pdf = await writes.get(req)?.catch(() => undefined)
    if (failure || !pdf) {
      if (pdf) await removePdf(pdf.key)
      if (failure instanceof NotPdf) return void res.status(415).json({ ok: false, error: 'Not a PDF' })
      if (failure instanceof multer.MulterError && failure.code === 'LIMIT_FILE_SIZE') {
        return void res.status(413).json({ ok: false, error: 'File too large' })
      }
      // Only a failed disk operation is the server's fault. Anything else is a broken request.
      if (failure instanceof Error && 'syscall' in failure) throw failure
      return void res.status(422).json({ ok: false, error: 'Invalid upload' })
    }
    let saved: Saved
    try {
      saved = save(req, pdf)
    } catch (error) {
      await removePdf(pdf.key)
      throw error
    }
    if ('error' in saved) {
      await removePdf(pdf.key)
      return void res.status(saved.status).json({ ok: false, error: saved.error })
    }
    if (saved.replaced) await removePdf(saved.replaced)
    res.set('Cache-Control', 'private, no-store').json({ ok: true, data: saved.data })
  }
}

function disposition(title: string, download: boolean) {
  const name = [...title.replace(/[\p{C}\\/:*?"<>|%]+/gu, ' ').trim()].slice(0, 120).join('') || 'document'
  const encoded = encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  const plain = /^[\x20-\x7e]+$/.test(name) ? name : 'document'
  return `${download ? 'attachment' : 'inline'}; filename="${plain}.pdf"; filename*=UTF-8''${encoded}.pdf`
}

/**
 * Sends the file a record points at. `find` checks the record on every request,
 * and browsers must revalidate their copy, so unpublishing takes effect at once.
 */
export function sendPdf(find: (req: Request) => { key: string; title: string } | undefined, { ranges = true } = {}): RequestHandler {
  return (req, res, next) => {
    function send(missing?: string) {
      const pdf = find(req)
      if (!pdf || pdf.key === missing) {
        if (pdf) console.error('Document file is missing', pdf.key)
        res.status(404).set('Cache-Control', 'no-store')
        // Without a range, continue to the shop's not found page.
        if (req.headers.range) res.end()
        else next()
        return
      }
      res.sendFile(pdf.key, {
        root: documentsDir, acceptRanges: ranges, lastModified: false,
        headers: {
          'Content-Type': 'application/pdf', 'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': disposition(pdf.title, req.query.download !== undefined),
          'Cache-Control': 'private, no-cache', ETag: `"${pdf.key}"`,
          // The site's policy blocks plugins, which some browsers use to show a PDF.
          'Content-Security-Policy': "frame-ancestors 'none'",
        },
      }, (error?: Error & { status?: number; code?: string; headers?: Record<string, string> }) => {
        if (!error || res.headersSent || error.code === 'ECONNABORTED') return
        // A replacement can remove the file between the lookup and the read.
        if (error.status === 404) send(pdf.key)
        else if (error.status && error.status < 500) res.status(error.status).set(error.headers ?? {}).end()
        else next(error)
      })
    }
    send()
  }
}
