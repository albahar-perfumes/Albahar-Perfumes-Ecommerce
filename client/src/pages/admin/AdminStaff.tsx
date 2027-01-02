import { useRef, useState, type SubmitEvent } from 'react'
import { flushSync } from 'react-dom'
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
import { passwordProblem } from '../../../../server/lib/password'
import { UnsavedChanges } from './UnsavedChanges'
import { isEdited } from './useUnsavedChanges'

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
  const { user, changePassword } = useAuth()
  const { data, loading, error, reload } = useAdminFetch(getStaff)
  const [editor, setEditor] = useState<StaffMember | 'new' | 'password' | null>(null)
  const [confirm, setConfirm] = useState<StaffMember | null>(null)
  const person = typeof editor === 'string' ? null : editor
  const [saving, setSaving] = useState(false)
  const [edited, setEdited] = useState(false)
  const [failure, setFailure] = useState(0)
  const passwordFailures = {
    mismatch: i18n.t('Passwords do not match'),
    same: i18n.t('Choose a password different from your current one.'),
    short: i18n.t('Password must be at least 8 characters'),
    long: i18n.t('Shorten your password. The limit is 72 English letters or 36 Arabic letters.'),
    wrong: i18n.t('Your current password is incorrect.'),
    locked: i18n.t('Too many attempts. Try again in 15 minutes.'),
    refused: i18n.t('Could not change your password. Check the passwords you entered and try again.'),
    unknown: i18n.t('We could not confirm whether your password changed. If you need to sign in again, try your new password first.'),
  }
  const [passwordFailure, setPasswordFailure] = useState<keyof typeof passwordFailures | null>(null)
  const [passwordChanged, setPasswordChanged] = useState(false)
  const passwordForm = useRef<HTMLFormElement>(null)
  const passwordResult = useRef<HTMLParagraphElement>(null)
  const title = i18n.t('Staff')
  const add = i18n.t('Add staff member')
  const edit = i18n.t('Edit')
  const changeMine = i18n.t('Change my password')
  const available = permissions.filter(p => can(user, p))
  const canManageAccess = (member: StaffMember) => member.permissions.every(p => can(user, p))
  const readOnlyAccess = person && !canManageAccess(person)
  const heading = useRef<HTMLHeadingElement>(null)

  // On a phone the admin links fill the first screen.
  function reveal(element: HTMLElement | null = heading.current) {
    element?.scrollIntoView({ block: 'center', behavior: 'instant' })
  }

  function show(next: typeof editor, changed = false) {
    flushSync(() => {
      setFailure(0)
      setPasswordFailure(null)
      setPasswordChanged(changed)
      setEditor(next)
      setEdited(false)
    })
    const target = changed ? passwordResult.current : heading.current
    target?.focus({ preventScroll: true })
    reveal(target)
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
      reveal()
    } finally { setSaving(false) }
  }

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name')).trim()
    const email = String(form.get('email')).trim()
    const normalizePhone = (value: string) => value.replace(/[\s-]/g, '')
    const phone = normalizePhone(String(form.get('phone')))
    const phoneChanged = !person || phone !== normalizePhone(person.phone ?? '')
    const selected = available.filter(p => form.has(p))
    if (!name || (phoneChanged && !/^\+?\d{7,15}$/.test(phone))) {
      setFailure(422)
      reveal()
      return
    }
    const password = String(form.get('password') ?? '')
    const problem = password && passwordProblem(password)
    if (problem) {
      setFailure(0)
      return failPassword(problem, event.currentTarget)
    }
    if (!person) return submit(() => createStaff({ name, email, phone, permissions: selected, password }))
    const changes: StaffChanges = {}
    if (password) changes.password = password
    if (name !== person.name) changes.name = name
    if (email !== person.email) changes.email = email
    if (phoneChanged) changes.phone = phone
    if (!readOnlyAccess && permissions.some(p => selected.includes(p) !== person.permissions.includes(p))) changes.permissions = selected
    if (!Object.keys(changes).length) return show(null)
    await submit(() => updateStaff(person.id, changes))
  }

  const failedField = passwordFailure === 'mismatch' ? 'repeated' : passwordFailure === 'same' || passwordFailure === 'short' || passwordFailure === 'long' ? 'password' : 'current'
  const passwordError = (field: typeof failedField) => passwordFailure && field === failedField &&
    <p id="password-error" role="alert" className="mt-2 text-destructive">{passwordFailures[passwordFailure]}</p>
  const describePassword = (field: typeof failedField) => passwordFailure && field === failedField
    ? { 'aria-describedby': 'password-error', 'aria-invalid': !['locked', 'refused', 'unknown'].includes(passwordFailure) } : {}

  function failPassword(next: keyof typeof passwordFailures, form = passwordForm.current) {
    // The fields must be enabled again before one can take the focus.
    flushSync(() => { setSaving(false); setPasswordFailure(next) })
    const alert = form?.querySelector<HTMLElement>('[role=alert]')
    alert?.parentElement?.querySelector('input')?.focus({ preventScroll: true })
    if (alert) reveal(alert)
  }

  async function savePassword(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const form = new FormData(event.currentTarget)
    const [current, password, repeated] = ['current', 'password', 'repeated'].map(name => String(form.get(name)))
    if (password !== repeated) return failPassword('mismatch')
    if (password === current) return failPassword('same')
    const problem = passwordProblem(password)
    if (problem) return failPassword(problem)
    setSaving(true)
    setPasswordFailure(null)
    try {
      await changePassword(current, password)
      show(null, true)
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 0
      failPassword(status === 400 ? 'wrong' : status === 429 ? 'locked' : status >= 400 && status < 500 ? 'refused' : 'unknown')
    } finally { setSaving(false) }
  }

  const message = failure === 409 ? i18n.t('This email is already registered.')
    : failure === 422 ? i18n.t('Enter a name, a valid email and a phone number with 7 to 15 digits.')
    : failure === 403 ? i18n.t('You cannot make this change. Ask the owner.')
    : i18n.t('Could not save. Check the details and try again.')

  return (
    <div className="max-w-5xl">
      <Seo title={title} />
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold">{person ? <>{edit} <bdi>{person.name}</bdi></> : editor === 'password' ? changeMine : editor ? add : title}</h1>
        {!editor && <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {user?.role === 'owner' && <Button disabled={saving} variant="ghost" className="min-h-11" onClick={() => show('password')}>{changeMine}</Button>}
          <Button disabled={saving} onClick={() => show('new')}>{add}</Button>
        </div>}
      </div>
      <p ref={passwordResult} role="status" tabIndex={-1} className={passwordChanged ? 'mb-4' : ''}>{passwordChanged && i18n.t('Password changed. You are now signed out on all other devices.')}</p>
      {!!failure && <p role="alert" className="text-destructive mb-4">{message}</p>}
      {editor === 'password' ? <form ref={passwordForm} onSubmit={savePassword} onInput={e => setEdited(isEdited(e.currentTarget))} className="max-w-sm">
        {/* Password managers need the account name to update the right entry. */}
        <input type="email" name="username" autoComplete="username" value={user?.email ?? ''} readOnly hidden />
        <fieldset disabled={saving} onInput={() => { if (passwordFailure !== 'unknown') setPasswordFailure(null) }} className="min-w-0 space-y-4 [&_input]:mt-1">
          <p className="text-sm text-ink-muted">{i18n.t('Changing your password signs you out on all other devices. You stay signed in here. Keep your new password safe. You cannot reset it by email, and staff cannot reset it for you.')}</p>
          <div><label>{i18n.t('Current password')}<Input {...describePassword('current')} name="current" dir="ltr" type="password" autoComplete="current-password" required /></label>{passwordError('current')}</div>
          <div><label>{i18n.t('New Password')}<Input {...describePassword('password')} name="password" dir="ltr" type="password" autoComplete="new-password" required /></label>{passwordError('password')}</div>
          <div><label>{i18n.t('Confirm new password')}<Input {...describePassword('repeated')} name="repeated" dir="ltr" type="password" autoComplete="new-password" required /></label>{passwordError('repeated')}</div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 [&_button]:min-h-11">
            <Button type="submit" disabled={saving}>{i18n.t('Change password')}</Button>
            <Button type="button" variant="ghost" onClick={() => show(null)}>{i18n.t('Cancel')}</Button>
          </div>
        </fieldset>
      </form> : editor ? <form onSubmit={save} onInput={e => setEdited(isEdited(e.currentTarget))}>
        <fieldset disabled={saving} onInput={() => setPasswordFailure(null)} className="min-w-0 space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 [&_input]:mt-1">
            <label>{i18n.t('Name')}<Input name="name" dir="auto" defaultValue={person?.name} autoComplete="off" required maxLength={100} /></label>
            <label>{i18n.t('Email')}<Input name="email" dir="ltr" type="email" readOnly={!!readOnlyAccess} defaultValue={person?.email} autoComplete="off" required maxLength={254} /></label>
            <label>{i18n.t('Phone')}<Input name="phone" dir="ltr" type="tel" defaultValue={person?.phone ?? ''} autoComplete="off" required={!person || !!person.phone} maxLength={30} /></label>
            {!readOnlyAccess && <div><label>{person ? i18n.t('New password (optional)') : i18n.t('Password')}<Input {...describePassword('password')} name="password" dir="ltr" type="password" autoComplete="new-password" required={!person} /></label>{passwordError('password')}</div>}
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
      <UnsavedChanges when={edited} />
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
