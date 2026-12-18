import { useState } from 'react'
import { useLingui } from '@lingui/react'
import { getAdminCoupons, createAdminCoupon, updateAdminCoupon, deleteAdminCoupon } from '../../lib/api'
import { formatKWD } from '../../lib/pricing'
import { kuwaitInput, kuwaitTime, utcTime } from '../../lib/kuwaitTime'
import { useLocale } from '../../contexts/LocaleContext'
import { Input } from '../../components/Input'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PricingState } from '../../components/PageState'
import type { Coupon, Partner } from '../../lib/types'
import { useAdminFetch, useAdminPage } from '../../hooks/useAdminFetch'
import { useFailedSaveFocus, useInlineEditor } from '../../hooks/useInlineEditor'
import { fetchApi } from '../../lib/api/core'
import { AdminPagination } from '../../components/AdminPagination'
import { Seo } from '../../components/Seo'

export default function AdminCoupons() {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const partners = useAdminFetch(signal => fetchApi<Partner[]>('/admin/partners', undefined, signal))
  const { data, loading, error, reload, pagination } = useAdminPage(getAdminCoupons, i18n.t('Load failed'))
  const { editor, add, open, close } = useInlineEditor<Coupon>(loading)
  const [deleting, setDeleting] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const codeInput = useFailedSaveFocus(!!failure && !busy)
  const code = editor === 'new' ? null : editor
  const title = i18n.t('Discount codes')
  const failureMessage = failure === 'DUPLICATE_CODE' ? i18n.t('This discount code already exists.')
    : failure === 'CODE_IN_USE' ? i18n.t('Orders use this discount code. Deactivate it instead.')
    : i18n.t('Could not save. Check the details and try again.')

  async function write(action: () => Promise<unknown>) {
    setBusy(true); setFailure('')
    try {
      await action()
      close(); reload()
    } catch (e) {
      setFailure(e instanceof Error && e.message ? e.message : 'SAVE_FAILED')
    } finally { setBusy(false) }
  }

  function save(form: FormData) {
    const values: Partial<Coupon> = {
      code: String(form.get('code')), type: form.get('type') === 'fixed' ? 'fixed' : 'percentage',
      value: Number(form.get('value')), min_order: Number(form.get('min_order')),
      usage_limit: Number(form.get('usage_limit')) || null, per_customer_limit: Number(form.get('per_customer_limit')) || null,
      starts_at: utcTime(String(form.get('starts_at'))), expires_at: utcTime(String(form.get('expires_at'))),
      applies_to_sale_items: Number(form.has('sale')),
      partner_id: Number(form.get('partner_id')) || null,
    }
    void write(() => code ? updateAdminCoupon(code.id, values) : createAdminCoupon(values))
  }

  return <div className="max-w-5xl">
    <Seo title={title} />
    <div className="flex flex-wrap items-center justify-between mb-6 gap-3">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <Button ref={add} disabled={busy} onClick={() => { setFailure(''); if (editor) close(); else open('new') }}>{editor ? i18n.t('Cancel') : i18n.t('Add discount code')}</Button>
    </div>
    {editor && <form onSubmit={e => { e.preventDefault(); save(new FormData(e.currentTarget)) }}>
      {partners.error && <p role="alert">{i18n.t('Load failed')} <button type="button" className="min-h-11 min-w-11 underline" onClick={partners.reload}>{i18n.t('Retry')}</button></p>}
      {partners.data && <fieldset disabled={busy} className="min-w-0 mb-6 space-y-4 border-b border-border pb-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label>{i18n.t('Discount code')}<Input ref={codeInput} autoFocus required name="code" maxLength={60} defaultValue={code?.code} /></label>
          <label>{i18n.t('Type')}<select name="type" defaultValue={code?.type} className="block w-full min-h-11 border border-border rounded-sm px-3 bg-bg">
            <option value="percentage">{i18n.t('Percentage')}</option><option value="fixed">{i18n.t('Fixed (KWD)')}</option>
          </select></label>
          <label>{i18n.t('Value')}<Input required name="value" type="number" min="0.001" step="0.001" defaultValue={code?.value} /></label>
          <label>{i18n.t('Min order (KWD)')}<Input name="min_order" type="number" min="0" step="0.001" defaultValue={code?.min_order ?? 0} /></label>
          <label>{i18n.t('Total uses')}<Input name="usage_limit" type="number" min="1" defaultValue={code?.usage_limit ?? ''} /></label>
          <label>{i18n.t('Uses per phone')}<Input name="per_customer_limit" type="number" min="1" defaultValue={code?.per_customer_limit ?? ''} /></label>
          <label>{i18n.t('Partner')}<select name="partner_id" defaultValue={code?.partner_id ?? ''} className="block w-full min-h-11 border border-border rounded-sm px-3 bg-bg">
            <option value="">{i18n.t('No partner')}</option>
            {partners.data.filter(p => p.active || code?.partner_id === p.id).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 [&_label]:min-w-0 [&_input]:min-w-0 [&_input]:max-w-full">
          <label>{i18n.t('Starts in Kuwait')}<Input name="starts_at" type="datetime-local" defaultValue={kuwaitInput(code?.starts_at ?? null)} /></label>
          <label>{i18n.t('Ends in Kuwait')}<Input name="expires_at" type="datetime-local" defaultValue={kuwaitInput(code?.expires_at ?? null)} /></label>
        </div>
        <label className="flex items-center min-h-11 gap-3"><input className="size-5 accent-primary-button" type="checkbox" name="sale" defaultChecked={!!code?.applies_to_sale_items} />{i18n.t('Works on sale items')}</label>
        <Button>{i18n.t('Save discount code')}</Button>
      </fieldset>}
    </form>}
    {failure && <p role="alert" className="text-destructive mb-3">{failureMessage}</p>}
    <PricingState loading={loading} error={error} empty={!data.length}>
      {data.map(c => <div key={c.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border py-3">
        <div className="flex-1 min-w-[min(12rem,100%)]">
          <bdi className="font-semibold">{c.code}</bdi> · <bdi>{c.type === 'percentage' ? `${c.value}%` : formatKWD(c.value)}</bdi> · {c.active ? i18n.t('Active') : i18n.t('Inactive')}
          {c.partner_id && <p>{i18n.t('Partner')}: <bdi>{partners.data?.find(p => p.id === c.partner_id)?.name}</bdi></p>}
          <p className="text-sm text-ink-muted">{i18n.t('Used')}: {c.used_count}{c.usage_limit && ` / ${c.usage_limit}`} · {i18n.t('Min Order')}: <bdi>{formatKWD(c.min_order)}</bdi></p>
          {c.starts_at && <p className="text-sm">{i18n.t('Starts in Kuwait')}: {kuwaitTime(c.starts_at, locale)}</p>}
          {c.expires_at && <p className="text-sm">{i18n.t('Ends in Kuwait')}: {kuwaitTime(c.expires_at, locale)}</p>}
        </div>
        <fieldset disabled={busy || !!editor} className="flex flex-wrap min-w-0 gap-4 [&_button]:min-h-11">
          <Button data-edit-id={c.id} variant="ghost" onClick={() => { setFailure(''); open(c) }}>{i18n.t('Edit')}</Button>
          <Button variant="ghost" onClick={() => write(() => updateAdminCoupon(c.id,{ active: c.active ? 0 : 1 }))}>{c.active ? i18n.t('Deactivate') : i18n.t('Activate')}</Button>
          <Button variant="ghost" onClick={() => setDeleting(c.id)}>{i18n.t('Delete')}</Button>
        </fieldset>
      </div>)}
    </PricingState>
    <AdminPagination {...pagination} />
    {deleting !== null && <ConfirmDialog message={i18n.t('Delete this discount code?')} onConfirm={() => {
      void write(() => deleteAdminCoupon(deleting)); setDeleting(null)
    }} onCancel={() => setDeleting(null)} />}
  </div>
}
