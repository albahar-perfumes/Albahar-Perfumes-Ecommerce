import { useState } from 'react'
import { useLingui } from '@lingui/react'
import { getAdminCoupons, createAdminCoupon, updateAdminCoupon, deleteAdminCoupon } from '../../lib/api'
import { kuwaitInput, kuwaitTime, utcTime } from '../../lib/kuwaitTime'
import { KuwaitDateTime } from './KuwaitDateTime'
import { useLocale } from '../../contexts/LocaleContext'
import { Input } from '../../components/Input'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PricingState } from '../../components/PageState'
import type { Coupon, Partner } from '../../lib/types'
import { useAdminFetch, useAdminPage } from '../../hooks/useAdminFetch'
import { useFailedSaveFocus, useInlineEditor } from '../../hooks/useInlineEditor'
import { fetchApi } from '../../lib/api/core'
import { AdminPagination } from '../../components/AdminPagination'
import { DraftHeading } from './DraftHeading'
import { AdminIcon } from './AdminIcon'
import { Money } from './Money'
import { OffersTabs } from './OffersTabs'

export default function AdminCoupons() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const partners = useAdminFetch(signal => fetchApi<Partner[]>('/admin/partners', undefined, signal))
  const { data, loading, error, reload, pagination } = useAdminPage(getAdminCoupons, i18n.t('Load failed'))
  const { editor, add, open, close } = useInlineEditor<Coupon>(loading)
  const [deleting, setDeleting] = useState<Coupon | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [changed, setChanged] = useState(false)
  const codeInput = useFailedSaveFocus(!!failure, busy)
  const code = editor === 'new' ? null : editor
  const failureMessage = failure === 'DUPLICATE_CODE' ? i18n.t('This discount code already exists.')
    : failure === 'COUPON_CHANGED' && !editor ? i18n.t('The list changed. Check the updated list and try again.')
    : failure === 'COUPON_CHANGED' ? <>{i18n.t('Another editor saved changes. Reload to open the latest version.')} {i18n.t('Unsaved changes will be lost.')}</>
    : failure === 'CODE_IN_USE' ? i18n.t('Orders use this discount code. Deactivate it instead.')
    : i18n.t('Could not save. Check the details and try again.')

  async function write(action: () => Promise<unknown>) {
    setBusy(true); setFailure('')
    try {
      await action()
      close(); reload()
    } catch (e) {
      if (e instanceof Error && e.message === 'COUPON_CHANGED') reload()
      setFailure(e instanceof Error && e.message ? e.message : 'SAVE_FAILED')
    } finally { setBusy(false) }
  }

  function save(form: FormData) {
    const values: Partial<Coupon> = {
      code: String(form.get('code')).trim().toUpperCase(), type: form.get('type') === 'fixed' ? 'fixed' : 'percentage',
      value: Number(form.get('value')), min_order: Number(form.get('min_order')),
      usage_limit: Number(form.get('usage_limit')) || null, per_customer_limit: Number(form.get('per_customer_limit')) || null,
      starts_at: utcTime(String(form.get('starts_at'))), expires_at: utcTime(String(form.get('expires_at'))),
      applies_to_sale_items: Number(form.has('sale')),
      partner_id: Number(form.get('partner_id')) || null,
    }
    if (!code) return void write(() => createAdminCoupon(values))
    for (const key of Object.keys(values) as (keyof Coupon)[]) {
      // The date controls show minutes. Keep the original seconds unless the displayed time changed.
      const original = key === 'starts_at' || key === 'expires_at' ? utcTime(kuwaitInput(code[key])) : code[key]
      if (values[key] === original) delete values[key]
    }
    if (!Object.keys(values).length) { setFailure(''); close(); reload(); return }
    void write(() => updateAdminCoupon(code, values))
  }
  function edit(target: Coupon | 'new') {
    setFailure(''); setChanged(false)
    open(target)
  }
  const problem = failure && <p role="alert" className="py-2 text-destructive">{failureMessage}</p>

  if (editor) return <div className="max-w-[55rem]">
    <DraftHeading title={code ? code.code : i18n.t('New discount code')} changed={changed} busy={busy} onClose={() => { setFailure(''); close() }} />
    <form className="admin-fields" onChange={() => setChanged(true)} onSubmit={e => { e.preventDefault(); save(new FormData(e.currentTarget)) }}>
      {partners.error && <p role="alert">{i18n.t('Load failed')} <button type="button" className="admin-link" onClick={partners.reload}>{i18n.t('Retry')}</button></p>}
      {partners.data && <fieldset disabled={busy} className="min-w-0 space-y-4">
        <label className="block">{i18n.t('Discount code')}<Input ref={codeInput} autoFocus dir="ltr" autoCapitalize="characters" required name="code" maxLength={60} defaultValue={code?.code} /></label>
        <div className="admin-two">
          <label>{i18n.t('Type')}<select name="type" defaultValue={code?.type}>
            <option value="percentage">{i18n.t('Percentage')}</option><option value="fixed">{i18n.t('Fixed (KWD)')}</option>
          </select></label>
          <label>{i18n.t('Value')}<Input dir="ltr" required name="value" type="number" inputMode="decimal" min="0.001" step="0.001" defaultValue={code?.value} /></label>
          <label>{i18n.t('Min order (KWD)')}<Input dir="ltr" name="min_order" type="number" inputMode="decimal" min="0" step="0.001" defaultValue={code?.min_order ?? 0} /></label>
          <label>{i18n.t('Total uses')}<Input dir="ltr" name="usage_limit" type="number" inputMode="numeric" min="1" defaultValue={code?.usage_limit ?? ''} /></label>
          <label>{i18n.t('Uses per phone')}<Input dir="ltr" name="per_customer_limit" type="number" inputMode="numeric" min="1" defaultValue={code?.per_customer_limit ?? ''} /></label>
          <label>{i18n.t('Partner')}<select name="partner_id" defaultValue={code?.partner_id ?? ''}>
            <option value="">{i18n.t('No partner')}</option>
            {code?.partner_id && !partners.data.some(p => p.id === code.partner_id) && <option value={code.partner_id}>#{code.partner_id}</option>}
            {partners.data.filter(p => p.active || code?.partner_id === p.id).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-3">
          <KuwaitDateTime label={i18n.t('Starts in Kuwait')} name="starts_at" initial={code?.starts_at} />
          <KuwaitDateTime label={i18n.t('Ends in Kuwait')} name="expires_at" initial={code?.expires_at} />
        </div>
        <label className="admin-check"><input type="checkbox" name="sale" defaultChecked={!!code?.applies_to_sale_items} />{i18n.t('Works on sale items')}</label>
        {problem}
        <button className="admin-button admin-go w-full">{i18n.t('Save discount code')}</button>
      </fieldset>}
    </form>
  </div>

  return <div className="max-w-[55rem]">
    <OffersTabs />
    {problem}
    <PricingState loading={loading} error={error} empty={!data.length}>
      <ul className="divide-y divide-border">{data.map(c => <li key={c.id} className="py-3"><fieldset disabled={busy} className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex-1 min-w-[min(9rem,100%)]">
            <h2 className="font-semibold"><bdi>{c.code}</bdi></h2>
            <p className="text-sm"><span className={`font-semibold ${c.active ? 'text-success' : 'text-destructive'}`}>{c.active ? i18n.t('Active') : i18n.t('Inactive')}</span> · {c.type === 'percentage'
              ? i18n.t('{value}% off', { value: c.value }) : i18n.t('{amount} KWD off', { amount: c.value.toFixed(3) })}</p>
          </div>
          <button type="button" className="admin-button" onClick={() => write(() => updateAdminCoupon(c, { active: c.active ? 0 : 1 }))}>
            {c.active ? i18n.t('Deactivate') : i18n.t('Activate')} <span className="sr-only">{c.code}</span></button>
        </div>
        <div className="text-sm text-ink-muted">
          <p>{c.usage_limit ? i18n.t('Uses: {count} of {limit}', { count: c.used_count, limit: c.usage_limit }) : i18n.t('Uses: {count}', { count: c.used_count })}
            {c.min_order > 0 && <> · {i18n.t('Min Order')}: <Money amount={c.min_order} /></>}</p>
          {c.partner_id && <p>{i18n.t('Partner')}: <bdi>{partners.data?.find(p => p.id === c.partner_id)?.name}</bdi></p>}
          {c.starts_at && <p>{i18n.t('Starts in Kuwait')}: {kuwaitTime(c.starts_at, locale)}</p>}
          {c.expires_at && <p>{i18n.t('Ends in Kuwait')}: {kuwaitTime(c.expires_at, locale)}</p>}
        </div>
        <div className="flex flex-wrap gap-x-5">
          <button type="button" data-edit-id={c.id} className="admin-link" onClick={() => edit(c)}>{i18n.t('Edit')}<span className="sr-only">&nbsp;{c.code}</span></button>
          <button type="button" className="admin-link text-destructive" onClick={() => setDeleting(c)}>{i18n.t('Delete')}<span className="sr-only">&nbsp;{c.code}</span></button>
        </div>
      </fieldset></li>)}</ul>
    </PricingState>
    <AdminPagination {...pagination} />
    <button ref={add} type="button" className="admin-button admin-go w-full mt-3" disabled={busy} onClick={() => edit('new')}><AdminIcon name="plus" size={18} />{i18n.t('Add discount code')}</button>
    {deleting !== null && <ConfirmDialog message={i18n.t('Delete this discount code?')} onConfirm={() => {
      void write(() => deleteAdminCoupon(deleting)); setDeleting(null)
    }} onCancel={() => setDeleting(null)} />}
  </div>
}
