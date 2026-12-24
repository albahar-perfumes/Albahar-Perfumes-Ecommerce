import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { RequestHandler } from 'express'
import multer from 'multer'
import sharp from 'sharp'
import { getDb } from '../db/index.js'
import { houseFilm, type HeroCrop, type HomeSection } from './homepage.js'

const prefix = '/api/homepage/media/'
const imageFormats = new Set(['image/jpeg', 'image/png', 'image/webp'])
const videoFormats = new Set(['video/mp4', 'video/webm'])
const megabyte = 1024 * 1024
const multipart = multer({ limits: { files: 1, fields: 0, fileSize: 40 * megabyte + 1 } }).single('file')
const execute = promisify(execFile)

function hasMedia(section: HomeSection) {
  return section.type === 'hero' || section.type === 'banner' || section.type === 'text-image'
}

export function mediaUrls(sections: HomeSection[]) {
  return sections.flatMap(section => {
    if (!hasMedia(section)) return []
    return [section.content.desk, section.content.mobile].flatMap(crop => {
      if (!crop) return []
      return 'poster' in crop ? [crop.poster?.url, crop.video] : [crop.url]
    })
  }).filter((url): url is string => !!url && url.startsWith(prefix))
}

export function validMedia(section: HomeSection) {
  if (!hasMedia(section)) return true
  const db = getDb()
  for (const slot of ['desk', 'mobile'] as const) {
    const crop = section.content[slot]
    if (!crop) continue
    const poster = 'poster' in crop ? crop.poster : crop
    if (poster) {
      const { url, width, height } = poster
      if (!db.prepare('SELECT 1 FROM homepage_media WHERE url=? AND width=? AND height=?').get(url, width, height)) return false
    }
    if ('video' in crop && crop.video) {
      if (crop.video === houseFilm[slot]?.video) {
        if (crop.poster) return false
      } else if (!crop.poster || !db.prepare('SELECT 1 FROM homepage_media WHERE url=?').get(crop.video)) return false
    }
  }
  return true
}

// New files are staged privately. Keep files referenced by any of the three
// slots, even if someone reopens a draft several months later.
function pruneUploads(protectedUrls: string[]) {
  getDb().prepare(`DELETE FROM homepage_media WHERE created_at < unixepoch()-86400
    AND url NOT IN (SELECT value FROM json_each(?))`).run(JSON.stringify(protectedUrls))
}

async function decodePhoto(buffer: Buffer, type: string) {
  const image = sharp(buffer, { limitInputPixels: 32_000_000, failOn: 'warning' })
  const { format, width, height, pages } = await image.metadata()
  if (`image/${format}` !== type || (pages ?? 1) !== 1 || !width || !height || Math.min(width, height) < 240) return null
  return image.rotate().webp({ quality: 88 }).toBuffer({ resolveWithObject: true })
}

async function decodeMedia({ mimetype, buffer }: Express.Multer.File) {
  if (imageFormats.has(mimetype)) return { photo: await decodePhoto(buffer, mimetype), movie: null }
  const mp4 = mimetype === 'video/mp4'
  if (mp4 ? buffer.toString('ascii', 4, 8) !== 'ftyp' :
    buffer.readUInt32BE() !== 0x1a45dfa3 || !buffer.subarray(0, 128).includes('webm')) return null
  const cwd = await mkdtemp(join(tmpdir(), 'homepage-'))
  try {
    // Never pass an upload name to the decoder. Allow a single local container,
    // disable MOV external references, and discard audio, metadata and subtitles.
    await writeFile(join(cwd, 'input'), buffer)
    const { stdout } = await execute(process.env.FFMPEG_PATH || 'ffmpeg', [
      '-nostdin', '-v', 'error', '-xerror', '-max_alloc', '134217728', '-filter_threads', '1',
      '-protocol_whitelist', 'file', '-threads', '2', '-max_pixels', '8847360',
      ...(mp4 ? ['-f', 'mov', '-enable_drefs', '0', '-use_absolute_path', '0'] : ['-f', 'matroska']),
      '-i', 'input', '-map', '0:V:0', '-map_metadata', '-1', '-map_chapters', '-1', '-an',
      '-vf', 'fps=24,scale=min(2048\\,iw):min(2048\\,ih):force_original_aspect_ratio=decrease:force_divisible_by=2',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-threads', '2', '-pix_fmt', 'yuv420p',
      '-frames:v', '1441', '-fs', String(40 * megabyte), '-movflags', '+faststart', '-progress', 'pipe:1', 'clip.mp4',
      '-map', '0:V:0', '-frames:v', '1', '-threads', '1', 'poster.png',
    ], { cwd, timeout: 60_000, windowsHide: true, maxBuffer: 64 * 1024, killSignal: 'SIGKILL' })
    const frames = Number([...stdout.matchAll(/^frame=(\d+)/gm)].at(-1)?.[1])
    if (!Number.isInteger(frames) || frames < 24 || frames > 1440) return null
    const movie = await readFile(join(cwd, 'clip.mp4'))
    if (!movie.length || movie.length >= 40 * megabyte) return null
    return { photo: await decodePhoto(await readFile(join(cwd, 'poster.png')), 'image/png'), movie }
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}

let processing = 0
export function receiveMedia(protectedUrls: () => string[]): RequestHandler {
  return async (req, res) => {
    if (processing >= 2) return void res.status(503).json({ ok: false, error: 'Upload busy' })
    processing++
    try {
      const err = await new Promise<unknown>(resolve => multipart(req, res, error => resolve(error)))
      const file = req.file
      const video = file && videoFormats.has(file.mimetype)
      if ((err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') || (file && file.size > (video ? 40 : 8) * megabyte)) {
        return void res.status(413).json({ ok: false, error: 'File too large' })
      }
      if (err || !file?.size || (!video && !imageFormats.has(file.mimetype))) {
        return void res.status(422).json({ ok: false, error: 'Invalid upload' })
      }
      const media = await decodeMedia(file).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return 'unavailable' as const
        return null
      })
      if (media === 'unavailable') return void res.status(503).json({ ok: false, error: 'Media processor unavailable' })
      if (!media?.photo) return void res.status(422).json({ ok: false, error: 'Invalid media' })
      const { photo, movie } = media
      const db = getDb()
      const { width, height } = photo.info
      const url = `${prefix}${randomUUID()}.webp`
      const clip = movie ? `${prefix}${randomUUID()}.mp4` : null
      db.transaction(() => {
        pruneUploads(protectedUrls())
        const insert = db.prepare('INSERT INTO homepage_media (url,width,height,bytes) VALUES (?,?,?,?)')
        insert.run(url, width, height, photo.data)
        if (clip) insert.run(clip, width, height, movie)
      }).immediate()
      const data: HeroCrop = { poster: { url, width, height }, video: clip, x: 50, y: 50 }
      res.set('Cache-Control', 'private, no-store').json({ ok: true, data })
    } finally { processing-- }
  }
}

export function serveMedia(published: () => HomeSection[]): RequestHandler {
  return (req, res) => {
    const url = `${prefix}${req.params.filename}`
    res.set('Cache-Control', 'private, no-store').set('X-Content-Type-Options', 'nosniff')
    if (!req.user?.permissions.includes('manage_pages_and_content') && !mediaUrls(published()).includes(url)) {
      return void res.sendStatus(404)
    }
    const db = getDb()
    const size = db.prepare('SELECT length(bytes) FROM homepage_media WHERE url=?').pluck().get(url) as number | undefined
    if (!size) return void res.sendStatus(404)
    res.set('Accept-Ranges', 'bytes')
    const ranges = req.range(size)
    if (ranges === -1) return void res.set('Content-Range', `bytes */${size}`).sendStatus(416)
    const range = Array.isArray(ranges) && ranges.type === 'bytes' && ranges.length === 1 ? ranges[0] : null
    const { start, end } = range ?? { start: 0, end: size - 1 }
    if (range) res.status(206).set('Content-Range', `bytes ${start}-${end}/${size}`)
    const bytes = db.prepare('SELECT substr(bytes, ?, ?) FROM homepage_media WHERE url=?').pluck().get(start + 1, end - start + 1, url)
    res.type(url.endsWith('.mp4') ? 'video/mp4' : 'image/webp').send(bytes)
  }
}
