export function getProductImages(images: string | null): string[] {
  if (!images) return []
  try {
    const parsed = JSON.parse(images)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((f): f is string => typeof f === 'string').map((f) => `/imgs/${f}`)
  } catch {
    console.warn('Failed to parse product images JSON', images)
    return []
  }
}

// Approved edits of the house photographs. Replacing an image in the catalogue
// changes its filename, so a staff upload always takes precedence.
const prints: Readonly<Record<string, string>> = {
  'product-prachin-thai-oud': 'sun-prachin', 'product-hindi-antique-oud': 'sun-hindi',
  'product-koh-kong-oud': 'sun-koh', 'product-sumbawa-oud': 'sun-sumbawa', 'product-istanbul-rose': 'sun-istanbul',
  'product-signature-perfume-1': 'sun-signature', 'product-mystery-perfume-1': 'sun-mystery',
  'product-heritage-perfume-1': 'sun-heritage', 'product-joy-perfume-1': 'sun-joy', 'product-culture-perfume': 'sun-culture',
  'product-discovery-set-1': 'discovery', 'product-discovery-set-3': 'gift',
  'product-peach-musk': 'peach', 'product-pomegranate-musk': 'pomegranate', 'product-saffron-musk': 'saffron',
}

export function shopPhoto(file: string) {
  const stem = file.replace(/\.(?:webp|png|jpe?g)$/i, '')
  if (stem === 'product-discovery-set-2') return // The loose vials have incorrect labels.
  return Object.hasOwn(prints, stem) ? `/g1/${prints[stem]}.webp` : `/imgs/${file}`
}

export function galleryPhotos(images: string | null) {
  return getProductImages(images).flatMap(path => {
    const file = path.slice('/imgs/'.length)
    const src = shopPhoto(file)
    return src ? [{ file, src }] : []
  })
}

export function shopImages(images: string | null): string[] {
  return galleryPhotos(images).map(photo => photo.src)
}

/** The sources of a photo that the server can resize. The edited photos in /g1 have only one size. */
export function photoSources(src: string, size: number, phoneSize?: number) {
  if (!src.startsWith('/imgs/')) return []
  const resized = (width: number) => `${src.replace(/\.[^./]+$/, '.webp')}?w=${width}`
  return [
    ...phoneSize ? [{ media: '(width < 48rem)', srcSet: resized(phoneSize) }] : [],
    { media: undefined, srcSet: `${resized(size)} 1x, ${resized(Math.min(size * 2, 1600))} 2x` },
  ]
}

/** The main photo of a product page. Phones show it at a quarter of the screen's height, so 800 pixels are sharp there. */
export const mainPhoto = { size: 800, phoneSize: 800 }
