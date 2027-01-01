import { getProductImages } from '../../../server/lib/shopImages'

export function getFirstImage(images: string | null): string | null {
  const all = getProductImages(images)
  return all.length > 0 ? all[0] : null
}
