import { useState } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../components/Button'
import { Input, Textarea } from '../../components/Input'
import { PricingState } from '../../components/PageState'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { useFailedSaveFocus, useInlineEditor } from '../../hooks/useInlineEditor'
import { fetchApi } from '../../lib/api/core'
import type { Partner } from '../../lib/types'
import { UnsavedChanges } from './UnsavedChanges'
import { isEdited } from './useUnsavedChanges'

export default function AdminPartners() {
  const { i18n } = useLingui()
  const { data, loading, error, reload } = useAdminFetch(signal => fetchApi<Partner[]>('/admin/partners', undefined, signal))
  const { editor, add, open, close } = useInlineEditor<Partner>(loading)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [edited, setEdited] = useState(false)
  const nameInput = useFailedSaveFocus(failed && !saving)
  const current = editor === 'new' ? null : editor
  async function save(form: FormData) {
    setSaving(true); setFailed(false)
    try {
      await fetchApi(current ? `/admin/partners/${current.id}` : '/admin/partners', {
        method: current ? 'PATCH' : 'POST', body: JSON.stringify({ name: form.get('name'), phone: form.get('phone'), notes: form.get('notes'), active: form.has('active') }),
      })
      close(); reload()
    } catch { setFailed(true) } finally { setSaving(false) }
  }
  return <div className="max-w-4xl">
    <div className="flex flex-wrap gap-3 items-center justify-between mb-6">
      <h1 className="text-2xl font-semibold">{i18n.t('Partners')}</h1>
      <Button ref={add} disabled={saving} onClick={() => { if (editor) close(); else open('new'); setFailed(false); setEdited(false) }}>{editor ? i18n.t('Cancel') : i18n.t('Add partner')}</Button>
    </div>
    {editor && <form onInput={e => setEdited(isEdited(e.currentTarget))} onSubmit={e => { e.preventDefault(); void save(new FormData(e.currentTarget)) }}>
      <UnsavedChanges when={edited} />
      <fieldset disabled={saving} className="min-w-0 border-b border-border pb-5 mb-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label>{i18n.t('Name')}<Input ref={nameInput} autoFocus name="name" required dir="auto" maxLength={120} defaultValue={current?.name} /></label>
        <label>{i18n.t('Phone')}<Input name="phone" required dir="ltr" type="tel" maxLength={30} defaultValue={current?.phone} /></label>
        <label className="sm:col-span-2">{i18n.t('Notes')}<Textarea name="notes" dir="auto" maxLength={2000} defaultValue={current?.notes} /></label>
        <label className="flex gap-3 items-center min-h-11"><input type="checkbox" className="size-5 accent-primary-button" name="active" defaultChecked={current ? !!current.active : true} />{i18n.t('Active')}</label>
        <Button className="justify-self-end">{i18n.t('Save partner')}</Button>
      </fieldset>
      {failed && <p role="alert" className="text-destructive">{i18n.t('Could not save. Check the details and try again.')}</p>}
    </form>}
    <PricingState loading={loading} error={error} empty={!data?.length}>
      {data?.map(p => <div key={p.id} className="flex flex-wrap gap-4 items-center py-3 border-b border-border">
        <div className="flex-1 min-w-36"><bdi className="font-semibold">{p.name}</bdi> · <bdi dir="ltr">{p.phone}</bdi>
          <p dir="auto" className="text-ink-muted whitespace-pre-wrap">{p.notes}</p></div>
        <span>{p.active ? i18n.t('Active') : i18n.t('Inactive')}</span>
        <Button data-edit-id={p.id} variant="ghost" className="min-h-11 min-w-11" disabled={!!editor} onClick={() => { setEdited(false); open(p) }}>{i18n.t('Edit')}</Button>
      </div>)}
    </PricingState>
  </div>
}
