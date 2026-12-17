import { useRef, useState, type SubmitEvent } from 'react'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Input } from '../../components/Input'
import { PageState } from '../../components/PageState'
import { Seo } from '../../components/Seo'
import { useAuth } from '../../contexts/AuthContext'
import { useLocale } from '../../contexts/LocaleContext'
import { useAdminFetch } from '../../hooks/useAdminFetch'
import { HttpError } from '../../lib/api/core'
import { createStaff, getStaff, updateStaff, type StaffMember } from '../../lib/api/staff'
import { can, type Permission } from '../../lib/types'

const labels: Record<Permission, [string, string]> = {
  view_orders: ['View orders', 'عرض الطلبات'],
  pack_and_book_courier: ['Pack orders and book couriers', 'تجهيز الطلبات وحجز المندوب'],
  cancel_orders: ['Cancel orders', 'إلغاء الطلبات'],
  record_payments_and_refunds: ['Record payments and refunds', 'تسجيل المدفوعات والمبالغ المستردة'],
  mark_settlements_received: ['Mark settlements received', 'تأكيد استلام التسويات'],
  create_manual_orders: ['Create manual orders', 'إنشاء طلبات يدوية'],
  edit_products_and_stock: ['Edit products and stock', 'تعديل المنتجات والمخزون'],
  edit_wholesale_prices: ['Edit wholesale prices', 'تعديل أسعار الجملة'],
  manage_sales_and_discount_codes: ['Manage sales and discount codes', 'إدارة العروض وأكواد الخصم'],
  view_partner_reports: ['View partner reports', 'عرض تقارير الشركاء'],
  manage_pages_and_content: ['Manage pages and content', 'إدارة الصفحات والمحتوى'],
  manage_documents_and_library: ['Manage documents and library', 'إدارة المستندات والمكتبة'],
  manage_reviews: ['Manage reviews', 'إدارة التقييمات'],
  manage_staff: ['Manage staff', 'إدارة الموظفين'],
  edit_store_settings: ['Edit store settings', 'تعديل إعدادات المتجر'],
}
const permissions = Object.keys(labels) as Permission[]

export default function AdminStaff() {
  const { locale } = useLocale()
  const ar = locale === 'ar'
  const { user } = useAuth()
  const { data, loading, error, reload } = useAdminFetch(getStaff)
  const [editor, setEditor] = useState<StaffMember | 'new' | null>(null)
  const [confirm, setConfirm] = useState<StaffMember | null>(null)
  const person = editor === 'new' ? null : editor
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState(0)
  const title = ar ? 'الموظفون' : 'Staff'
  const add = ar ? 'إضافة موظف' : 'Add staff member'
  const edit = ar ? 'تعديل' : 'Edit'
  const available = permissions.filter(p => can(user, p))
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
    if (!person) return submit(() => createStaff({ name, email, phone, permissions: selected, password: String(form.get('password')) }))
    const changes: Partial<StaffMember> = {}
    if (name !== person.name) changes.name = name
    if (email !== person.email) changes.email = email
    if (phone !== (person.phone ?? '')) changes.phone = phone
    if (permissions.some(p => selected.includes(p) !== person.permissions.includes(p))) changes.permissions = selected
    if (!Object.keys(changes).length) return show(null)
    await submit(() => updateStaff(person.id, changes))
  }

  const message = failure === 409 ? ar ? 'هذا البريد مسجل بالفعل.' : 'This email is already registered.'
    : failure === 422 ? ar ? 'أدخل الاسم وبريدًا صالحًا ورقم هاتف من 7 إلى 15 رقمًا.' : 'Enter a name, a valid email and a phone number with 7 to 15 digits.'
    : failure === 403 ? ar ? 'ليس لديك صلاحية لهذا التغيير. راجع المالك.' : 'You cannot make this change. Ask the owner.'
    : ar ? 'تعذر الحفظ. تحقق من البيانات وحاول مرة أخرى.' : 'Could not save. Check the details and try again.'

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
            <label>{ar ? 'الاسم' : 'Name'}<Input name="name" dir="auto" defaultValue={person?.name} autoComplete="off" required maxLength={100} /></label>
            <label>{ar ? 'البريد الإلكتروني' : 'Email'}<Input name="email" dir="ltr" type="email" defaultValue={person?.email} autoComplete="off" required maxLength={254} /></label>
            <label>{ar ? 'الهاتف' : 'Phone'}<Input name="phone" dir="ltr" type="tel" defaultValue={person?.phone ?? ''} autoComplete="off" required={!person || !!person.phone} maxLength={30} /></label>
            {!person && <label>{ar ? 'كلمة المرور' : 'Password'}<Input name="password" dir="ltr" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /></label>}
          </div>
          <fieldset className="min-w-0 border-y border-border py-3">
            <legend className="pe-3 font-semibold">{ar ? 'الصلاحيات' : 'Permissions'}</legend>
            <div className="grid gap-x-5 sm:grid-cols-2 xl:grid-cols-3">
              {available.map(p => <label key={p} className="flex gap-3 items-center min-h-11 cursor-pointer text-sm">
                <input type="checkbox" name={p} defaultChecked={person?.permissions.includes(p)} className="size-5 shrink-0 accent-primary" />{labels[p][ar ? 1 : 0]}
              </label>)}
            </div>
          </fieldset>
          {person && <p className="text-sm text-ink-muted">{ar ? 'تغيير البريد الإلكتروني أو الصلاحيات يُنهي جميع جلسات الموظف.' : 'Changing the email or permissions signs this person out on all devices.'}</p>}
          <div className="flex gap-5">
            <Button type="submit" disabled={saving}>{ar ? 'حفظ' : 'Save'}</Button>
            <Button type="button" variant="ghost" onClick={() => show(null)}>{ar ? 'إلغاء' : 'Cancel'}</Button>
          </div>
        </fieldset>
      </form> : <PageState loading={loading} error={error && (ar ? 'تعذر تحميل الموظفين. أعد تحميل الصفحة.' : 'Could not load staff. Refresh the page.')} empty={!data?.length} emptyMessage={ar ? 'لا يوجد موظفون بعد.' : 'No staff members yet.'}>
        <ul className="divide-y divide-border border-y border-border">
          {data?.map(person => <li key={person.id} className="grid gap-3 py-5 lg:grid-cols-[1fr_2fr_auto]">
            <div>
              <h2 className="font-semibold"><bdi>{person.name}</bdi> {person.disabled && <span className="text-sm text-destructive">{ar ? 'معطّل' : 'Disabled'}</span>}</h2>
              <p className="text-sm text-ink-muted"><bdi>{person.email}</bdi></p>
              <p className="text-sm text-ink-muted"><bdi dir="ltr">{person.phone}</bdi></p>
            </div>
            <p className="text-sm leading-6">{person.permissions.map(p => labels[p][ar ? 1 : 0]).join(ar ? '، ' : ', ') || (ar ? 'بلا صلاحيات' : 'No permissions')}</p>
            {user?.id !== person.id && person.permissions.every(p => can(user, p)) && <div className="flex items-start gap-5 text-sm [&_button]:min-h-11">
              <Button disabled={saving} variant="ghost" onClick={() => show(person)}>{edit}</Button>
              <Button disabled={saving} variant="ghost" onClick={() => setConfirm(person)}>
                {person.disabled ? ar ? 'تفعيل' : 'Enable' : ar ? 'تعطيل' : 'Disable'}
              </Button>
            </div>}
          </li>)}
        </ul>
      </PageState>}
      {confirm && <ConfirmDialog message={confirm.disabled
        ? ar ? `هل تريد السماح للموظف ${confirm.name} بتسجيل الدخول مجددًا؟` : `Allow ${confirm.name} to sign in again?`
        : ar ? `هل تريد تعطيل حساب ${confirm.name} وإنهاء جميع جلساته الآن؟` : `Disable ${confirm.name} and sign them out on all devices now?`}
        onCancel={() => setConfirm(null)} onConfirm={() => {
          setConfirm(null)
          void submit(() => updateStaff(confirm.id, { disabled: !confirm.disabled }))
        }} />}
    </div>
  )
}
