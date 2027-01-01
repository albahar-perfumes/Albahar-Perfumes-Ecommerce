import type { Stats } from 'node:fs'
import sharp from 'sharp'

// Every photo at every width the shop uses takes about 40 MB today.
const limit = 64 * 1024 * 1024
/** The key and objects around each photo take memory too, which matters for thousands of tiny photos. */
const cost = (photo: Buffer) => photo.length + 1024

/** Resized photos, least recently used first. */
const kept = new Map<string, Buffer>()
let keptBytes = 0
const unfinished = new Map<string, ReturnType<typeof resize>>()

async function resize(path: string, width: number) {
  const image = sharp(path)
  // Some imported photos have a .webp name but JPEG or PNG contents.
  const metadata = await image.metadata().catch(() => null)
  if (!metadata) return 'unreadable'
  if (metadata.format === 'webp' && (!width || (metadata.width ?? 0) <= width)) return 'original'
  if (width) image.resize({ width, withoutEnlargement: true })
  return image.webp({ quality: 80 }).toBuffer()
}

function keep(key: string, photo: Buffer) {
  kept.set(key, photo)
  keptBytes += cost(photo)
  for (const [oldKey, old] of kept) {
    if (keptBytes <= limit) break
    kept.delete(oldKey)
    keptBytes -= cost(old)
  }
}

/** Changes with every replacement of a file. The change time moves even when a copy keeps the size and the modification time. */
export const photoVersion = ({ mtimeMs, ctimeMs, size }: Stats) => `${mtimeMs}-${ctimeMs}-${size}`

/**
 * Gives a photo as WebP at a width, or at its own size for width 0. 'original' means the file can be sent as it is.
 * Requests for the same size share the work, and a replaced file gets a new key.
 */
export async function resizedPhoto(path: string, file: Stats, width: number) {
  const key = `${path}|${photoVersion(file)}|${width}`
  const photo = kept.get(key)
  if (photo) {
    kept.delete(key)
    kept.set(key, photo)
    return photo
  }
  let work = unfinished.get(key)
  if (!work) {
    work = resize(path, width).then(result => {
      if (typeof result !== 'string') keep(key, result)
      return result
    }).finally(() => unfinished.delete(key))
    unfinished.set(key, work)
  }
  return work
}
