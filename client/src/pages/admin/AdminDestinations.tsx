import { useState, type SubmitEvent } from 'react'
import { Link } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import type { AdminDestination } from '../../../../server/lib/destinations'
import { countries } from '../../../../server/lib/destinations'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Input } from '../../components/Input'
import { PageState } from '../../components/PageState'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { countryName } from '../../lib/abroad'
import { getAdminDestinations, saveDestination } from '../../lib/api/shipping'
import { AdminHeading } from './AdminHeading'
import { UnsavedChanges } from './UnsavedChanges'

const grid = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-3'

/** The countries that Pack N Move delivers to, with the price and terms that shoppers see. */
export default function AdminDestinations() {
  const { i18n } = useLingui()
  const { data, loading, error, reload } = useAdminFetch(getAdminDestinations)
  const [saved, setSaved] = useState<Partial<Record<string, AdminDestination>>>({})
  const [open, setOpen] = useState<string>()
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [next, setNext] = useState<string>()
  const list = data?.destinations.map(d => saved[d.country] ?? d) ?? []
  const current = list.find(d => d.country === open) ?? list[0]
  const show = (country: string) => { setOpen(country); setDirty(false); setNext(undefined) }

  return <div className="max-w-[55rem]">
    <AdminHeading title={i18n.t('International shipping')} />
    <PageState loading={loading} error={error && i18n.t('Failed to load data')}>
      {data && !data.ready && <p role="alert" className="mb-4 bg-surface px-3 py-2.5 font-semibold">
        {i18n.t('Pack N Move is not connected, so shoppers cannot choose any of these countries. Ask the developer to add its address and key to the server.')}</p>}
      <div role="group" aria-label={i18n.t('Countries')} className="flex flex-wrap gap-2 mb-4">
        {list.map(d => <button key={d.country} type="button" className="admin-chip" aria-pressed={d === current} aria-disabled={saving}
          onClick={() => { if (d !== current && !saving) { if (dirty) setNext(d.country); else show(d.country) } }}>
          {countryName(d.country)} · {d.enabled ? i18n.t('Open for orders') : i18n.t('Closed')}</button>)}
      </div>
      {current && <DestinationForm key={`${current.country} ${current.revision}`} destination={current} saving={saving} setSaving={setSaving} onDirty={() => setDirty(true)}
        justSaved={saved[current.country] === current} reload={() => { setSaved({}); setDirty(false); reload() }}
        onSaved={d => { setSaved(all => ({ ...all, [d.country]: d })); setDirty(false) }} />}
    </PageState>
    {next && <ConfirmDialog message={i18n.t('Open another country? You will lose your unsaved changes.')} onCancel={() => setNext(undefined)} onConfirm={() => show(next)} />}
    <UnsavedChanges when={dirty} />
  </div>
}

function DestinationForm({ destination, saving, setSaving, justSaved, onDirty, onSaved, reload }: {
  destination: AdminDestination; saving: boolean; setSaving: (saving: boolean) => void; justSaved: boolean; onDirty: () => void; onSaved: (saved: AdminDestination) => void; reload: () => void
}) {
  const { i18n } = useLingui()
  const { country, revision } = destination
  const [enabled, setEnabled] = useState(destination.enabled)
  const [rates, setRates] = useState(destination.rates.map(rate => ({ upToKg: String(rate.upToKg), fee: rate.fee.toFixed(3) })))
  const [touched, setTouched] = useState(false)
  const [error, setError] = useState('')
  const change = () => { setTouched(true); setError(''); onDirty() }

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const data = new FormData(event.currentTarget)
    const text = (name: string) => String(data.get(name) ?? '').trim()
    const amount = (name: string) => text(name) ? Number(text(name)) : null
    setSaving(true); setError('')
    try {
      onSaved(await saveDestination(country, revision, {
        enabled, estimate: { ar: text('ar'), en: text('en') }, duties: text('duties') === 'DDP' ? 'DDP' : 'DAP',
        freeOver: amount('freeOver'), exchangeRate: amount('exchangeRate'),
        rates: rates.map(rate => ({ upToKg: Number(rate.upToKg), fee: Number(rate.fee) })),
        allowAlcohol: data.has('allowAlcohol'), allowAgarwood: data.has('allowAgarwood'),
      }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'FAILED')
    } finally { setSaving(false) }
  }
  function problem() {
    switch (error) {
      case 'POLICY_REQUIRED': return <>{i18n.t('Publish the international shipping policy before you open a country.')}{' '}
        <Link className="admin-link" to="/admin/policies/international">{i18n.t('Open the policy')}</Link></>
      case 'RATES_REQUIRED': return i18n.t('Add at least one shipping rate before you open this country.')
      case 'ESTIMATE_REQUIRED': return i18n.t('Enter the delivery estimate in both languages before you open this country.')
      case 'EXCHANGE_RATE_REQUIRED': return i18n.t('Enter the exchange rate before you open this country.')
      case 'DESTINATION_CHANGED': return <>{i18n.t('Another editor saved changes. Reload to open the latest version.')} {i18n.t('Unsaved changes will be lost.')}{' '}
        <button type="button" className="admin-link" onClick={reload}>{i18n.t('Reload')}</button></>
      default: return i18n.t('Could not save. Check the details and try again.')
    }
  }

  return <form className="admin-fields space-y-4" onSubmit={e => void save(e)} onInput={change}>
    <fieldset disabled={saving} className="min-w-0 space-y-4">
      <label className="admin-check"><input type="checkbox" role="switch" className="admin-switch" checked={enabled} onChange={e => setEnabled(e.target.checked)} />
        {i18n.t('Ship orders to {country}', { country: countryName(country) })}</label>

      <section className="admin-section"><h2>{i18n.t('Shipping rates')}</h2>
        <p className="text-sm text-ink-muted">{i18n.t('Each rate covers parcels up to its weight. A shopper cannot order a parcel that is heavier than the last rate. A large, light parcel counts by its size.')}</p>
        {rates.map((rate, i) => {
          const set = (part: Partial<typeof rate>) => setRates(all => all.map((old, j) => i === j ? { ...old, ...part } : old))
          return <div key={i} className="flex flex-wrap gap-2.5 items-end mt-2">
            <label className="flex-[1_1_6.5rem]">{i18n.t('Up to (kg)')}<Input dir="ltr" type="number" inputMode="decimal" step="0.001" max="100" required
              min={i ? Number(rates[i - 1].upToKg) + 0.001 : 0.001} value={rate.upToKg} onChange={e => set({ upToKg: e.target.value })} /></label>
            <label className="flex-[1_1_6.5rem]">{i18n.t('Fee (KD)')}<Input dir="ltr" type="number" inputMode="decimal" step="0.001" min="0.001" required value={rate.fee} onChange={e => set({ fee: e.target.value })} /></label>
            <button type="button" className="admin-link text-destructive" aria-label={i18n.t('Remove rate {number}', { number: i + 1 })}
              onClick={() => { setRates(all => all.filter((_, j) => j !== i)); change() }}>{i18n.t('Remove')}</button>
          </div>
        })}
        <button type="button" className="admin-button mt-3" onClick={() => { setRates(all => [...all, { upToKg: '', fee: '' }]); change() }}>{i18n.t('Add rate')}</button>
      </section>

      <section className="admin-section"><h2>{i18n.t('What shoppers see')}</h2>
        <div className={grid}>
          {(['ar', 'en'] as const).map(lang => <label key={lang}>{lang === 'ar' ? i18n.t('Delivery estimate (AR)') : i18n.t('Delivery estimate (EN)')}
            <Input name={lang} lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} maxLength={240} defaultValue={destination.estimate[lang]} /></label>)}
          <label>{i18n.t('Free delivery from (KD, optional)')}<Input name="freeOver" dir="ltr" type="number" inputMode="decimal" min="0" step="0.001" defaultValue={destination.freeOver ?? ''} /></label>
          <label>{i18n.t('1 KWD in {currency}', { currency: countries[country].currency })}<Input name="exchangeRate" dir="ltr" type="number" inputMode="decimal" min="0.0001" step="any" defaultValue={destination.exchangeRate ?? ''} /></label>
          <label>{i18n.t('Import duties')}<select name="duties" defaultValue={destination.duties} onChange={change}>
            <option value="DAP">{i18n.t('DAP: the customer pays before delivery')}</option>
            <option value="DDP">{i18n.t('DDP: the store pays')}</option></select></label>
        </div>
        <p className="mt-2 text-sm text-ink-muted">{i18n.t('Choose DDP only if Pack N Move bills the store for duties. The exchange rate only sets the approximate total. The store always charges in KWD.')}</p>
      </section>

      <section className="admin-section"><h2>{i18n.t('Restricted contents')}</h2>
        <p className="text-sm text-ink-muted">{i18n.t('Turn these on only with written approval from Pack N Move and from the authorities of this country.')}</p>
        <label className="admin-check"><input type="checkbox" name="allowAlcohol" defaultChecked={destination.allowAlcohol} />{i18n.t('Allow products with alcohol')}</label>
        <label className="admin-check"><input type="checkbox" name="allowAgarwood" defaultChecked={destination.allowAgarwood} />{i18n.t('Allow products with agarwood (oud)')}</label>
      </section>
    </fieldset>
    {error && <p role="alert" className="text-destructive font-semibold">{problem()}</p>}
    <p role="status" className="font-semibold text-success">{justSaved && !touched && i18n.t('Saved.')}</p>
    <button className="admin-button admin-go" aria-disabled={saving}>{saving ? i18n.t('Saving...') : i18n.t('Save')}</button>
  </form>
}
