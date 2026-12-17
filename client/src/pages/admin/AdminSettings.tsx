import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { i18n } from '@lingui/core'
import { useLingui } from '@lingui/react'
import { Button } from '../../components/Button'
import { Input } from '../../components/Input'
import { useAuth } from '../../contexts/AuthContext'
import { useSettings, type StoreSettings } from '../../contexts/SettingsContext'

export default function AdminSettings() {
  useLingui()
  const { user } = useAuth()
  const { settings, save, failed, reload } = useSettings()
  const [section, setSection] = useState('delivery')
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<'saved' | 'error' | null>(null)
  if (user?.role !== 'owner' && !user?.permissions?.includes('edit_store_settings')) return <Navigate to="/admin" replace />
  if (!settings) return failed ? <Button onClick={reload}>{i18n.t('Retry')}</Button> : (
    <div className="space-y-4" role="status" aria-label={i18n.t('Loading...')}>
      <div className="w-48 h-9 rounded-sm bg-surface" />
      <div className="h-48 rounded-sm bg-surface" />
    </div>
  )

  const sections = {
    delivery: i18n.t('Delivery and returns'), contact: i18n.t('Contact details'),
    social: i18n.t('Social links'), announcement: i18n.t('Announcement bar'),
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const value = (name: string) => String(data.get(name) ?? '').trim()
    const localized = { ar: value('ar'), en: value('en') }
    let changes: Partial<StoreSettings>
    switch (section) {
      case 'delivery':
        changes = {
          deliveryFee: Number(value('deliveryFee')), cashOrderLimit: Number(value('cashOrderLimit')),
          freeDeliveryThreshold: value('threshold') ? Number(value('threshold')) : null,
          returnDays: Number(value('returnDays')), deliveryEstimate: localized,
        }
        break
      case 'contact': changes = { whatsapp: value('whatsapp'), phone: value('phone'), email: value('email') }; break
      case 'social': changes = { instagram: value('instagram'), tiktok: value('tiktok'), facebook: value('facebook'), snapchat: value('snapchat') }; break
      default: changes = { announcement: { ...localized, enabled: data.has('enabled'), link: value('link') } }
    }
    setSaving(true)
    try { await save(changes); setResult('saved') }
    catch { setResult('error') }
    finally { setSaving(false) }
  }
  const copy = section === 'announcement' ? settings.announcement : settings.deliveryEstimate
  return (
    <form onSubmit={submit} onChange={() => setResult(null)} className="max-w-5xl">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-6">
        <h1 className="font-display text-3xl">{i18n.t('Store settings')}</h1>
        <Button disabled={saving}>{saving ? i18n.t('Saving...') : i18n.t('Save section')}</Button>
      </div>
      <div className="grid lg:grid-cols-[12rem_1fr] gap-6">
        <nav className="flex flex-wrap lg:flex-col gap-1 lg:border-e border-border pe-3">
          {Object.entries(sections).map(([key, label]) => (
            <button type="button" key={key} disabled={saving} aria-pressed={key === section}
              className="min-h-11 px-3 text-start rounded-sm hover:bg-surface aria-pressed:bg-primary-dim/30 aria-pressed:text-primary-text"
              onClick={() => { setSection(key); setResult(null) }}>{label}</button>
          ))}
        </nav>
        <fieldset key={section} disabled={saving} className="min-w-0 grid sm:grid-cols-2 gap-4 items-end [&_input]:mt-1">
          {section === 'delivery' && <>
            <label>{i18n.t('Fallback delivery fee (KD)')}<Input name="deliveryFee" type="number" min="0" step="0.001" required defaultValue={settings.deliveryFee} /></label>
            <label>{i18n.t('Free delivery from (KD, optional)')}<Input name="threshold" type="number" min="0" step="0.001" defaultValue={settings.freeDeliveryThreshold ?? ''} /></label>
            <label>{i18n.t('Cash order limit (KD)')}<Input name="cashOrderLimit" type="number" min="0" step="0.001" required defaultValue={settings.cashOrderLimit} /></label>
            <label>{i18n.t('Return window for sealed products (days)')}<Input name="returnDays" type="number" min="1" max="3650" required defaultValue={settings.returnDays} /></label>
            <h2 className="sm:col-span-2 text-xl font-display mt-3">{i18n.t('Delivery estimate')}</h2>
          </>}
          {section === 'contact' && <>
            <label>{i18n.t('WhatsApp with country code')}<Input dir="ltr" name="whatsapp" type="tel" required defaultValue={settings.whatsapp} /></label>
            <label>{i18n.t('Phone')}<Input dir="ltr" name="phone" type="tel" required defaultValue={settings.phone} /></label>
            <label>{i18n.t('Email')}<Input dir="ltr" name="email" type="email" defaultValue={settings.email} /></label>
          </>}
          {section === 'social' && <>
            <label>{i18n.t('Instagram')}<Input dir="ltr" name="instagram" type="url" required defaultValue={settings.instagram} /></label>
            <label>{i18n.t('TikTok')}<Input dir="ltr" name="tiktok" type="url" required defaultValue={settings.tiktok} /></label>
            <label>{i18n.t('Facebook')}<Input dir="ltr" name="facebook" type="url" required defaultValue={settings.facebook} /></label>
            <label>{i18n.t('Snapchat')}<Input dir="ltr" name="snapchat" type="url" required defaultValue={settings.snapchat} /></label>
          </>}
          {section === 'announcement' && <>
            <label className="flex items-center min-h-11 gap-2"><input name="enabled" type="checkbox" defaultChecked={settings.announcement.enabled} />{i18n.t('Show announcement')}</label>
            <label>{i18n.t('Link (optional)')}<Input dir="ltr" name="link" defaultValue={settings.announcement.link} /></label>
          </>}
          {(section === 'delivery' || section === 'announcement') && <>
            <label>{i18n.t('Arabic')}<Input dir="rtl" lang="ar" maxLength={240} name="ar" required={section === 'delivery'} defaultValue={copy.ar} /></label>
            <label>{i18n.t('English')}<Input dir="ltr" lang="en" maxLength={240} name="en" required={section === 'delivery'} defaultValue={copy.en} /></label>
          </>}
          {result === 'saved' && <p role="status">{i18n.t('Settings saved')}</p>}
          {result === 'error' && <p className="sm:col-span-2 text-destructive" role="alert">{i18n.t('Could not save this section. Check the fields and try again.')}</p>}
        </fieldset>
      </div>
    </form>
  )
}
