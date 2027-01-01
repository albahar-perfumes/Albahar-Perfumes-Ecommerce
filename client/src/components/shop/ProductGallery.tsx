import { useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import type { Product } from '../../lib/types'
import { ShopPhoto } from './ShopPhoto'
import { SaveProduct } from './SaveProduct'
import { galleryPhotos, mainPhoto } from '../../lib/shopImages'
import { useLocale } from '../../contexts/LocaleContext'
import { ShopIcon } from './ShopIcon'

export function ProductGallery({ product, name }: { product: Product; name: string }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const [selected, setSelected] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const photos = galleryPhotos(product.images)
  const photo = photos[selected]
  const alt = (file: string) => product.details?.alt?.[file]?.[locale]
  const description = photo && alt(photo.file)
  return <div className="g1-gallery">
    <div className="g1-gallery-main">
      <ShopPhoto src={photo?.src} alt={description || name} {...mainPhoto} priority />
      {photo && <button type="button" className="g1-zoom" aria-label={`${i18n.t('Enlarge photo')}: ${description || name}`}
        onClick={() => dialog.current?.showModal()}><ShopIcon name="expand" /></button>}
      <SaveProduct id={product.id} name={name} />
    </div>
    {photos.length > 1 && <div className="g1-thumbnails">
      {photos.map(({ src, file }, i) => <button type="button" key={`${i}:${file}`} aria-pressed={i === selected}
        aria-label={alt(file) || i18n.t('Product photo {number}', { number: i + 1 })} onClick={() => setSelected(i)}>
        <ShopPhoto src={src} size={64} />
      </button>)}
      <span>{i18n.t('Product photo {number}', { number: selected + 1 })}</span>
    </div>}
    {photo && <dialog className="g1-lightbox" ref={dialog} aria-label={name}>
      <button type="button" onClick={() => dialog.current?.close()}>{i18n.t('Close')}</button>
      <ShopPhoto src={photo.src} alt={description || name} size={1600} />
      {description && <p>{description}</p>}
    </dialog>}
  </div>
}
