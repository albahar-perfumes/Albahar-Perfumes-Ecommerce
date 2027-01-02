import { useState } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../components/Button'
import { Input } from '../../components/Input'
import { PricingState } from '../../components/PageState'
import { useLocale } from '../../contexts/LocaleContext'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { useFailedSaveFocus, useInlineEditor } from '../../hooks/useInlineEditor'
import { KuwaitDateTime } from './KuwaitDateTime'
import { getCategories } from '../../lib/api/products'
import { fetchApi } from '../../lib/api/core'
import { kuwaitTime, utcTime } from '../../lib/kuwaitTime'
import { DraftHeading } from './DraftHeading'
import { AdminIcon } from './AdminIcon'
import { OffersTabs } from './OffersTabs'

type Target = { product_id: number; variant_id: number | null }
type Product = Target & { category_id: number; name_en: string; name_ar: string; size_en: string | null; size_ar: string | null }
type Sale = { id: number; name: string; type: 'fixed' | 'percentage'; value: number; starts_at: string; ends_at: string | null; active: number;
  status: 'running' | 'upcoming' | 'ended' | 'paused'; overlaps: string[] }
type Sales = { products: Product[]; sales: Sale[]; targets: (Target & { sale_id: number; migrated_value: number | null })[] }
type NewSale = Pick<Sale, 'name' | 'type' | 'value' | 'starts_at' | 'ends_at'> & { targets: { product_id: number; variant_id?: number }[] }

const tones = { running: 'text-success', upcoming: '', ended: '', paused: 'text-destructive' }

export default function AdminSales() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { data, loading, error, reload } = useAdminFetch(async signal => {
    const [data, categories] = await Promise.all([fetchApi<Sales>('/admin/sales', undefined, signal), getCategories(signal, 'no-cache')])
    return { ...data, categories }
  })
  const { editor, add, open, close } = useInlineEditor<Sale>(loading)
  const [fixed, setFixed] = useState(false)
  const [category, setCategory] = useState('')
  const [selected, setSelected] = useState<Product[]>([])
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState(false)
  const [changed, setChanged] = useState(false)
  const nameInput = useFailedSaveFocus(failure, saving)
  const statuses = { running: i18n.t('Running'), upcoming: i18n.t('Upcoming'), ended: i18n.t('Ended'), paused: i18n.t('Paused') }
  const options = data?.products.filter((p,i,all) => (!category || p.category_id === Number(category)) &&
    (fixed || i === 0 || all[i-1].product_id !== p.product_id)) ?? []
  const conflicts = data?.sales.filter(s => s.active && start && end && s.starts_at < utcTime(end)! && (!s.ends_at || s.ends_at > utcTime(start)!) &&
    data.targets.some(t => t.sale_id === s.id && selected.some(p => p.product_id === t.product_id && (!fixed || !t.variant_id || p.variant_id === t.variant_id)))) ?? []
  const saleName = (name: string) => name === 'Migrated sale' ? i18n.t('Migrated sale') : name
  function discount({ id, type, value }: Sale) {
    if (type === 'percentage') return i18n.t('{value}% off', { value })
    // Each product in a migrated sale keeps its own discount. Compare fils, because the saved amounts are not exact.
    const migrated = new Set(data?.targets.flatMap(t => t.sale_id === id && t.migrated_value !== null ? Math.round(t.migrated_value * 1000) : []))
    if (migrated.size > 1) return i18n.t('Varies by product')
    const [only = value * 1000] = migrated
    return i18n.t('{amount} KWD off', { amount: (only / 1000).toFixed(3) })
  }
  function targetNames({ id }: Sale) {
    const targets = data?.targets.filter(t => t.sale_id === id) ?? []
    const names = targets.flatMap(t => {
      const product = data?.products.find(p => p.product_id === t.product_id && (!t.variant_id || p.variant_id === t.variant_id))
      if (!product) return []
      const [name, size] = locale === 'ar' ? [product.name_ar, product.size_ar] : [product.name_en, product.size_en]
      return t.variant_id && size ? `${name} (${size})` : name
    })
    return names.length > 2 ? i18n.t('{name} and {count, plural, one {# other} other {# others}}', { name: names[0], count: names.length - 1 }) : names.join(locale === 'ar' ? '، ' : ', ')
  }
  const warning = (names: string[]) => names.length > 0 && <p role="status" className="text-primary-text bg-surface-raised p-3">
    {i18n.t('Overlapping sales: {sales}. The lowest price wins.', { sales: names.map(saleName).join(', ') })}</p>

  function reset() {
    close(); setSelected([]); setFixed(false); setCategory(''); setStart(''); setEnd(''); setFailure(false); setChanged(false)
  }
  async function save(body: NewSale | { active: boolean }, id?: number) {
    setSaving(true); setFailure(false)
    try {
      await fetchApi(id ? `/admin/sales/${id}` : '/admin/sales', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) })
      reset(); reload()
    } catch { setFailure(true) } finally { setSaving(false) }
  }
  const problem = failure && <p role="alert" className="py-2 text-destructive">{i18n.t('Could not save. Check the details and try again.')}</p>

  if (editor) return <div className="max-w-[55rem]">
    <DraftHeading title={i18n.t('New sale')} changed={changed || selected.length > 0} busy={saving} onClose={reset} />
    <form className="admin-fields" onChange={() => setChanged(true)} onSubmit={e => {
      e.preventDefault()
      const form = new FormData(e.currentTarget)
      void save({ name: String(form.get('name')), type: fixed ? 'fixed' : 'percentage', value: Number(form.get('value')),
        starts_at: utcTime(start)!, ends_at: utcTime(end), targets: selected.map(p => ({ product_id: p.product_id, variant_id: fixed ? p.variant_id ?? undefined : undefined })) })
    }}>
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        <label className="block">{i18n.t('Name')}<Input ref={nameInput} autoFocus dir="auto" name="name" required maxLength={120} /></label>
        <div className="admin-two">
          <label>{i18n.t('Type')}<select value={fixed ? 'fixed' : 'percentage'} onChange={e => { setFixed(e.target.value === 'fixed'); setSelected([]) }}>
            <option value="percentage">{i18n.t('Percentage')}</option><option value="fixed">{i18n.t('Fixed (KWD)')}</option>
          </select></label>
          <label>{i18n.t('Value')}<Input dir="ltr" required name="value" type="number" inputMode="decimal" min="0.001" step="0.001" max={fixed ? 1000000 : 100} /></label>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-3">
          <KuwaitDateTime required label={i18n.t('Starts in Kuwait')} name="starts_at" onChange={setStart} />
          <KuwaitDateTime required label={i18n.t('Ends in Kuwait')} name="ends_at" onChange={setEnd} />
        </div>
        <label className="block">{i18n.t('Category')}<select value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">{i18n.t('All categories')}</option>
          {data?.categories.map(c => <option key={c.id} value={c.id}>{locale === 'ar' ? c.name_ar : c.name_en}</option>)}
        </select></label>
        <div className="flex flex-wrap gap-3 items-center">
          {!fixed && <Button type="button" className="min-h-11" variant="ghost" onClick={() => setSelected([...new Set([...selected, ...options])])}>{i18n.t('Select all shown')}</Button>}
          <Button type="button" className="min-h-11" variant="ghost" onClick={() => setSelected([])}>{i18n.t('Clear selection')}</Button>
        </div>
        <p>{fixed ? i18n.t('Choose each size to include.') : i18n.t('All sizes of each selected product are included.')}</p>
        <div className="max-h-64 overflow-auto divide-y divide-border">
          {options.map(p => <label className="admin-check py-1" key={`${p.product_id}:${p.variant_id}`}>
            <input type="checkbox" checked={selected.includes(p)} onChange={e => setSelected(e.target.checked ? [...selected,p] : selected.filter(x => x !== p))} />
            <span className="flex-1 min-w-0">{locale === 'ar' ? p.name_ar : p.name_en}</span> {fixed && <bdi>{locale === 'ar' ? p.size_ar : p.size_en}</bdi>}
          </label>)}
        </div>
        {warning(conflicts.map(s => s.name))}
        {problem}
        <button className="admin-button admin-go w-full" disabled={!selected.length || !start || end <= start}>{i18n.t('Schedule sale')} ({selected.length})</button>
      </fieldset>
    </form>
  </div>

  return <div className="max-w-[55rem]">
    <OffersTabs />
    {problem}
    <PricingState loading={loading} error={error} empty={!data?.sales.length}>
      <ul className="divide-y divide-border">{data?.sales.map(s => <li key={s.id} className="py-3 space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex-1 min-w-[min(9rem,100%)]">
            <h2 className="font-semibold"><bdi>{saleName(s.name)}</bdi></h2>
            <p className="text-sm"><span className={`font-semibold ${tones[s.status]}`}>{statuses[s.status]}</span> · {discount(s)}</p>
          </div>
          {s.status !== 'ended' && <button type="button" className="admin-button" disabled={saving} onClick={() => save({ active: !s.active },s.id)}>
            {s.active ? i18n.t('Pause') : i18n.t('Resume')} <span className="sr-only">{saleName(s.name)}</span></button>}
        </div>
        <p className="text-sm text-ink-muted">{targetNames(s)}</p>
        <p className="text-sm text-ink-muted">{i18n.t('Kuwait time')}: {kuwaitTime(s.starts_at,locale)} / {s.ends_at ? kuwaitTime(s.ends_at,locale) : i18n.t('No end date')}</p>
        {s.status !== 'ended' && warning(s.overlaps)}
      </li>)}</ul>
    </PricingState>
    <button ref={add} type="button" className="admin-button admin-go w-full mt-3" disabled={saving || !data} onClick={() => { setFailure(false); open('new') }}><AdminIcon name="plus" size={18} />{i18n.t('Add sale')}</button>
  </div>
}
