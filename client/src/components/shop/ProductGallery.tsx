import { useState } from 'react'
import { useLingui } from '@lingui/react'
import type { Product } from '../../lib/types'
import { ShopPhoto } from './ShopPhoto'
import { SaveProduct } from './SaveProduct'
import { shopImages } from '../../lib/shopImages'

export function ProductGallery({ product, name }: { product: Product; name: string }) {
  const { i18n } = useLingui()
  const [selected, setSelected] = useState(0)
  const photos = shopImages(product.images)
  return <div className="g1-gallery">
    <div className="g1-gallery-main">
      <ShopPhoto src={photos[selected]} alt={name} size={800} priority />
      <SaveProduct id={product.id} name={name} />
    </div>
    {photos.length > 1 && <div className="g1-thumbnails">
      {photos.map((src, i) => <button type="button" key={`${i}:${src}`} aria-pressed={i === selected}
        aria-label={i18n.t('Product photo {number}', { number: i + 1 })} onClick={() => setSelected(i)}>
        <ShopPhoto src={src} size={64} />
      </button>)}
    </div>}
  </div>
}
