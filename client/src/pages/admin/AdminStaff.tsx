import { useRef, useState, type SubmitEvent } from 'react'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Input } from '../../components/Input'
import { PageState } from '../../components/PageState'
import { Seo } from '../../components/Seo'
import { useAuth } from '../../contexts/AuthContext'
import { useLingui } from '@lingui/react'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { HttpError } from '../../lib/api/core'
import { createStaff, getStaff, updateStaff, type StaffChanges, type StaffMember } from '../../lib/api/staff'
import { can, type Permission } from '../../lib/types'

export default function AdminStaff() {
  const { i18n } = useLingui()
  const labels: Record<Permission, string> = {
    view_orders: i18n.t('View orders'),
    pack_and_book_courier: i18n.t('Pack orders and book couriers'),
    cancel_orders: i18n.t('Cancel orders'),
    record_payments_and_refunds: i18n.t('Record payments and refunds'),
    mark_settlements_received: i18n.t('Mark settlements received'),
    create_manual_orders: i18n.t('Create manual orders'),
    edit_products_and_stock: i18n.t('Edit products and stock'),
    edit_wholesale_prices: i18n.t('Edit wholesale prices'),
    manage_sales_and_discount_codes: i18n.t('Manage sales and discount codes'),
    view_partner_reports: i18n.t('View partner reports'),
    manage_pages_and_content: i18n.t('Manage pages and content'),
    manage_documents_and_library: i18n.t('Manage documents and library'),
    manage_reviews: i18n.t('Manage reviews'),
    manage_staff: i18n.t('Manage staff'),
    edit_store_settings: i18n.t('Edit store settings'),
  }
  const permissions = Object.keys(labels) as Permission[]
  const { user } = useAuth()
  const { data, loading, error, reload } = useAdminFetch(getStaff)
  const [editor, setEditor] = useState<StaffMember | 'new' | null>(null)
  const [confirm, setConfirm] = useState<StaffMember | null>(null)
  const person = editor === 'new' ? null : editor
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState(0)
  const title = i18n.t('Staff')
  const add = i18n.t('Add staff member')
  const edit = i18n.t('Edit')
  const available = permissions.filter(p => can(user, p))
  const canManageAccess = (member: StaffMember) => member.permissions.every(p => can(user, p))
  const readOnlyAccess = person && !canManageAccess(person)
  const heading = useRef<HTMLHeadingElement>(null)

  function show(next: typeof editor) {
    setFailure(0)
    setEditor(next)
    heading.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }

  async function submit(write: () => Promise<unknown>) {
    if (saving) return
    setSaving(true)
    setFailure(0)
    try {
      await write()
      if (editor) show(null)
      reload()
    } catch (err) {
      setFailure(err instanceof HttpError ? err.status : 500)
      window.scrollTo(0, 0)
    } finally { setSaving(false) }
  }

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name')).trim()
    const email = String(form.get('email')).trim()
    const phone = String(form.get('phone')).replace(/[\s-]/g, '')
    const selected = available.filter(p => form.has(p))
    if (!name || ((!person || phone) && !/^\+?\d{7,15}$/.test(phone))) {
      setFailure(422)
      window.scrollTo(0, 0)
      return
    }
    const password = String(form.get('password') ?? '')
    if (!person) return submit(() => createStaff({ name, email, phone, permissions: selected, password }))
    const changes: StaffChanges = {}
    if (password) changes.password = password
    if (name !== person.name) changes.name = name
    if (email !== person.email) changes.email = email
    if (phone !== (person.phone ?? '')) changes.phone = phone
    if (!readOnlyAccess && permissions.some(p => selected.includes(p) !== person.permissions.includes(p))) changes.permissions = selected
    if (!Object.keys(changes).length) return show(null)
    await submit(() => updateStaff(person.id, changes))
  }

  const message = failure === 409 ? i18n.t('This email is already registered.')
    : failure === 422 ? i18n.t('Enter a name, a valid email and a phone number with 7 to 15 digits.')
    : failure === 403 ? i18n.t('You cannot make this change. Ask the owner.')
    : i18n.t('Could not save. Check the details and try again.')

  return (
    <div className="max-w-5xl">
      <Seo title={title} />
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold">{person ? <>{edit} <bdi>{person.name}</bdi></> : editor ? add : title}</h1>
        {!editor && <Button disabled={saving} onClick={() => show('new')}>{add}</Button>}
      </div>
      {!!failure && <p role="alert" className="text-destructive mb-4">{message}</p>}
      {editor ? <form onSubmit={save}>
        <fieldset disabled={saving} className="min-w-0 space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 [&_input]:mt-1">
            <label>{i18n.t('Name')}<Input name="name" dir="auto" defaultValue={person?.name} autoComplete="off" required maxLength={100} /></label>
            <label>{i18n.t('Email')}<Input name="email" dir="ltr" type="email" readOnly={!!readOnlyAccess} defaultValue={person?.email} autoComplete="off" required maxLength={254} /></label>
            <label>{i18n.t('Phone')}<Input name="phone" dir="ltr" type="tel" defaultValue={person?.phone ?? ''} autoComplete="off" required={!person || !!person.phone} maxLength={30} /></label>
            {!readOnlyAccess && <label>{person ? i18n.t('New password (optional)') : i18n.t('Password')}<Input name="password" dir="ltr" type="password" autoComplete="new-password" required={!person} minLength={8} maxLength={128} /></label>}
          </div>
          {readOnlyAccess ? <p>{i18n.t('Ask the owner to change this email or permissions.')}</p> : <fieldset className="min-w-0 border-y border-border py-3">
            <legend className="pe-3 font-semibold">{i18n.t('Permissions')}</legend>
            <div className="grid gap-x-5 sm:grid-cols-2 xl:grid-cols-3">
              {available.map(p => <label key={p} className="flex gap-3 items-center min-h-11 cursor-pointer text-sm">
                <input type="checkbox" name={p} defaultChecked={person?.permissions.includes(p)} className="size-5 shrink-0 accent-primary" />{labels[p]}
              </label>)}
            </div>
            {available.some(p => ['pack_and_book_courier', 'cancel_orders', 'record_payments_and_refunds', 'mark_settlements_received'].includes(p)) &&
              <p className="text-sm text-ink-muted mt-2">{i18n.t('Select View orders to use packing, cancellation, payment and settlement controls.')}</p>}
          </fieldset>}
          {person && !readOnlyAccess && <p className="text-sm text-ink-muted">{i18n.t('Changing the email, password or permissions signs this person out on all devices.')}</p>}
          <div className="flex flex-wrap gap-x-5 gap-y-2 [&_button]:min-h-11 [&_button]:shrink-0">
            <Button type="submit" disabled={saving}>{i18n.t('Save')}</Button>
            <Button type="button" variant="ghost" onClick={() => show(null)}>{i18n.t('Cancel')}</Button>
          </div>
        </fieldset>
      </form> : <PageState loading={loading} error={error && i18n.t('Could not load staff. Refresh the page.')} empty={!data?.length} emptyMessage={i18n.t('No staff members yet.')}>
        <ul className="divide-y divide-border border-y border-border">
          {data?.map(person => <li key={person.id} className="grid gap-3 py-5 lg:grid-cols-[1fr_2fr_auto]">
            <div>
              <h2 className="font-semibold"><bdi>{person.name}</bdi> {person.disabled && <span className="text-sm text-destructive">{i18n.t('Disabled')}</span>}</h2>
              <p className="text-sm text-ink-muted"><bdi>{person.email}</bdi></p>
              <p className="text-sm text-ink-muted"><bdi dir="ltr">{person.phone}</bdi></p>
            </div>
            <p className="text-sm leading-6">{person.permissions.map(p => labels[p]).join(i18n.locale === 'ar' ? '، ' : ', ') || i18n.t('No permissions')}</p>
            {user?.id !== person.id && <div className="flex items-start gap-5 text-sm [&_button]:min-h-11">
              <Button disabled={saving} variant="ghost" onClick={() => show(person)}>{edit}</Button>
              {canManageAccess(person) && <Button disabled={saving} variant="ghost" onClick={() => setConfirm(person)}>
                {person.disabled ? i18n.t('Enable') : i18n.t('Disable')}
              </Button>}
            </div>}
          </li>)}
        </ul>
      </PageState>}
      {confirm && <ConfirmDialog message={confirm.disabled
        ? i18n.t('Allow {name} to sign in again?', { name: confirm.name })
        : i18n.t('Disable {name} and sign them out on all devices now?', { name: confirm.name })}
        onCancel={() => setConfirm(null)} onConfirm={() => {
          setConfirm(null)
          void submit(() => updateStaff(confirm.id, { disabled: !confirm.disabled }))
        }} />}
    </div>
  )
}
