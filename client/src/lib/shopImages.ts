import { getProductImages } from './images'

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
