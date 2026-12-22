import { i18n } from '@lingui/core'
import { useWishlist } from '../../contexts/WishlistContext'
import { ShopIcon } from './ShopIcon'

export function SaveProduct({ id, name }: { id: number; name: string }) {
  const { ids, loading, error, toggle, retry } = useWishlist()
  const saved = ids.includes(id)
  return <button type="button" className="g1-save" aria-pressed={saved} aria-disabled={loading}
    aria-label={error ? i18n.t('Retry loading saved products') : i18n.t('Save {name}', { name })}
    onClick={() => {
      if (loading) return
      if (error) retry()
      else toggle(id)
    }}>
    <ShopIcon name="heart" filled={saved} />
    {error && <span className="g1-save-warning" aria-hidden="true">!</span>}
  </button>
}
