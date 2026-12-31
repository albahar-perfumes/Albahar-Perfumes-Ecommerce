import { useMemo, useState, type SubmitEvent } from 'react'
import { useLingui } from '@lingui/react'
import { countryCodes, originCodes, type Contents, type Parcel, type ProductShipping } from '../../../../server/lib/destinations'
import { Input } from '../../components/Input'
import { PageState } from '../../components/PageState'
import { useLocale } from '../../contexts/LocaleContext'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { countryName } from '../../lib/abroad'
import { HttpError } from '../../lib/api/core'
import { getProductShipping, saveProductShipping, type SavedShipping } from '../../lib/api/shipping'
import type { Product } from '../../lib/types'
import { sizesOf } from './sizeDraft'

const grid = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-3'
const blank: SavedShipping = { revision: 0, shipping: { hsCode: '', origin: '', contents: null, agarwood: null, countries: [], parcels: {} } }
const measures = ['weightG', 'lengthCm', 'widthCm', 'heightCm'] as const
const isContents = (value: FormDataEntryValue | null): value is Contents => value === 'alcohol' || value === 'oil' || value === 'solid'

/** What customs and the courier need to know about a product. Until it is complete, shoppers abroad cannot order the product. */
export function ShippingEditor({ product, onDirty }: { product: Product; onDirty: (dirty: boolean) => void }) {
  const { i18n } = useLingui()
  const { data, loading, error, reload } = useAdminFetch(async signal => await getProductShipping(product.id, signal) ?? blank, [product.id])
  const [saved, setSaved] = useState<SavedShipping>()
  const current = saved ?? data
  return <PageState loading={loading} error={error && i18n.t('Failed to load data')}>
    {current && <ShippingForm key={current.revision} product={product} saved={current} justSaved={!!saved} onDirty={onDirty}
      onSaved={next => { setSaved(next); onDirty(false) }} reload={() => { setSaved(undefined); onDirty(false); reload() }} />}
  </PageState>
}

function ShippingForm({ product, saved: { shipping, revision }, justSaved, onDirty, onSaved, reload }: {
  product: Product; saved: SavedShipping; justSaved: boolean; onDirty: (dirty: boolean) => void; onSaved: (saved: SavedShipping) => void; reload: () => void
}) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const sizes = sizesOf(product)
  const origins = useMemo(() => {
    const names = new Intl.DisplayNames(locale, { type: 'region' })
    return originCodes.map(code => ({ code, name: names.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name, locale))
  }, [locale])
  // The options change places with the language, so the browser must not keep the choice itself.
  const [origin, setOrigin] = useState(shipping.origin)
  const [parcels, setParcels] = useState(() => Object.fromEntries(Object.entries(shipping.parcels).map(([size, parcel]) =>
    [size, Object.fromEntries(measures.map(name => [name, String(parcel[name])])) as Partial<Record<keyof Parcel, string>>])))
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<'changed' | 'failed'>()
  const labels = { weightG: i18n.t('Weight (g)'), lengthCm: i18n.t('Length (cm)'), widthCm: i18n.t('Width (cm)'), heightCm: i18n.t('Height (cm)') }
  const started = (size: number) => measures.some(name => parcels[size]?.[name])
  const change = () => { setTouched(true); setProblem(undefined); onDirty(true) }

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const data = new FormData(event.currentTarget)
    const contents = data.get('contents'), agarwood = data.get('agarwood')
    const next: ProductShipping = {
      hsCode: String(data.get('hsCode')).trim(), origin,
      contents: isContents(contents) ? contents : null, agarwood: agarwood ? agarwood === 'yes' : null,
      countries: countryCodes.filter(code => data.getAll('countries').includes(code)),
      parcels: Object.fromEntries(sizes.filter(({ id }) => started(id)).map(({ id }) => {
        const number = (name: keyof Parcel) => Number(parcels[id][name])
        return [id, { weightG: number('weightG'), lengthCm: number('lengthCm'), widthCm: number('widthCm'), heightCm: number('heightCm') }]
      })),
    }
    setSaving(true); setProblem(undefined)
    try { onSaved(await saveProductShipping(product.id, revision, next)) } catch (e) {
      setProblem(e instanceof HttpError && e.status === 409 ? 'changed' : 'failed')
      setSaving(false)
    }
  }

  return <form className="admin-fields space-y-3" onSubmit={e => void save(e)} onInput={change}>
    <p className="text-sm text-ink-muted">{i18n.t('Shoppers outside Kuwait can order this product only when all of these details are complete.')}</p>
    <fieldset disabled={saving} className="min-w-0 space-y-3">
      <div className={grid}>
        <label>{i18n.t('Customs (HS) code')}<Input name="hsCode" dir="ltr" inputMode="numeric" pattern="\d{6,12}" title={i18n.t('6 to 12 digits')} defaultValue={shipping.hsCode} /></label>
        <label>{i18n.t('Country of origin')}<select value={origin} onChange={e => { setOrigin(e.target.value); change() }}>
          <option value="">{i18n.t('Not checked')}</option>
          {origins.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
        </select></label>
        <label>{i18n.t('Contents')}<select name="contents" defaultValue={shipping.contents ?? ''} onChange={change}>
          <option value="">{i18n.t('Not checked')}</option>
          <option value="alcohol">{i18n.t('Contains alcohol')}</option>
          <option value="oil">{i18n.t('Oil, no alcohol')}</option>
          <option value="solid">{i18n.t('Solid')}</option>
        </select></label>
        <label>{i18n.t('Agarwood (oud)')}<select name="agarwood" defaultValue={shipping.agarwood === null ? '' : shipping.agarwood ? 'yes' : 'no'} onChange={change}>
          <option value="">{i18n.t('Not checked')}</option>
          <option value="yes">{i18n.t('Contains agarwood')}</option>
          <option value="no">{i18n.t('No agarwood')}</option>
        </select></label>
      </div>
      <fieldset><legend className="font-semibold">{i18n.t('Countries that allow this product')}</legend>
        <div className="flex flex-wrap gap-x-6">{countryCodes.map(code => <label key={code} className="admin-check">
          <input type="checkbox" name="countries" value={code} defaultChecked={shipping.countries.includes(code)} />{countryName(code)}</label>)}</div>
      </fieldset>
      {sizes.map(size => <fieldset key={size.id} className="min-w-0">
        <legend className="font-semibold">{size.id ? i18n.t('One packed unit of {size}', { size: locale === 'ar' ? size.name_ar : size.name_en }) : i18n.t('One packed unit')}</legend>
        <div className="admin-size">{measures.map(name => <label key={name}>{labels[name]}
          <Input dir="ltr" type="number" inputMode="decimal" min={name === 'weightG' ? 1 : 0.1} max={name === 'weightG' ? 100000 : 200} step={name === 'weightG' ? 1 : 0.1}
            required={started(size.id)} value={parcels[size.id]?.[name] ?? ''}
            onChange={e => setParcels(all => ({ ...all, [size.id]: { ...all[size.id], [name]: e.target.value } }))} /></label>)}</div>
      </fieldset>)}
    </fieldset>
    {problem && <p role="alert" className="text-destructive font-semibold">{problem === 'failed' ? i18n.t('Could not save. Check the details and try again.')
      : <>{i18n.t('Another editor saved changes. Reload to open the latest version.')} {i18n.t('Unsaved changes will be lost.')}{' '}
        <button type="button" className="admin-link" onClick={reload}>{i18n.t('Reload')}</button></>}</p>}
    <p role="status" className="font-semibold text-success">{justSaved && !touched && i18n.t('Saved.')}</p>
    <button className="admin-button admin-go" aria-disabled={saving}>{saving ? i18n.t('Saving...') : i18n.t('Save shipping details')}</button>
  </form>
}
