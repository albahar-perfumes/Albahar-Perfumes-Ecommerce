import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FocusEvent, type SubmitEvent } from 'react'
import { i18n } from '@lingui/core'
import { useLingui } from '@lingui/react'
import { visibleCharacter } from '../../../../server/lib/settingTexts'
import { Button } from '../../components/Button'
import { Input, Textarea } from '../../components/Input'
import { useSettings, type DeliveryNumbers, type SettingsPatch, type StoreSettings } from '../../contexts/SettingsContext'
import { HttpError } from '../../lib/api/core'
import { ShopIcon } from '../../components/shop/ShopIcon'
import { focusOnMount } from './focusOnMount'
import { useUnsavedChanges } from './useUnsavedChanges'

/** Pasted text can contain line separators, which a dot does not match but the server accepts. */
const visibleText = `[\\s\\S]*${visibleCharacter}[\\s\\S]*`

/** After Tab, the browser scrolls only the cursor's line into view, so the notice or cookie prompt can cover the rest of the field. */
function showField({ target }: FocusEvent<HTMLElement>) {
  if (!(target instanceof HTMLTextAreaElement)) return
  requestAnimationFrame(() => {
    if (document.activeElement !== target) return
    const root = document.documentElement, style = getComputedStyle(root)
    const size = (name: string) => parseFloat(style.getPropertyValue(name)) || 0
    const prompt = document.querySelector('.cookie-strip')?.getBoundingClientRect().top ?? root.clientHeight
    const start = size('--admin-notice-height'), end = prompt - size('--purchase-height')
    const { top, bottom, height } = target.getBoundingClientRect()
    // A field taller than the free space shows from its first line.
    if (top < start || bottom > end) scrollBy({ top: top - start - Math.max(0, (end - start - height) / 2), behavior: 'instant' })
  })
}

export default function AdminSettings() {
  useLingui()
  const { stored: settings, save, failed, pending, reload } = useSettings()
  const [section, setSection] = useState('delivery')
  const [saving, setSaving] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [deliveryFrom, setDeliveryFrom] = useState<Partial<DeliveryNumbers>>({})
  const [conflict, setConflict] = useState(false)
  // `stale` means that a colleague changed the list after staff started from it. `reloading` holds the settings that staff chose to replace, until they edit again.
  const [searches, setSearches] = useState<NonNullable<SettingsPatch['popularSearches']> & { stale?: boolean; reloading?: StoreSettings }>()
  const addTerm = useRef<HTMLButtonElement>(null)
  const focusAddTerm = useRef(false)
  const [result, setResult] = useState<'saved' | 'error' | null>(null)
  const tabbing = useRef(false)
  const unsaved = !!searches || Object.keys(draft).length > 0
  const { dialog, ask } = useUnsavedChanges(unsaved)

  // Only Tab scrolls to a field. After a press, the second click of a double-click would land on another line.
  // Waiting for keyup is too late: Firefox can undo a scroll made then.
  useEffect(() => {
    const track = (event: Event) => { tabbing.current = event instanceof KeyboardEvent && event.type === 'keydown' && event.key === 'Tab' }
    const types = ['keydown', 'keyup', 'pointerdown']
    types.forEach(type => window.addEventListener(type, track, true))
    return () => types.forEach(type => window.removeEventListener(type, track, true))
  }, [])

  // Removing term 12 enables Add. Focus it before the next keyboard action.
  useLayoutEffect(() => {
    if (!focusAddTerm.current) return
    focusAddTerm.current = false
    addTerm.current?.focus()
  }, [searches])

  if (!settings) return failed ? <Button onClick={reload}>{i18n.t('Retry')}</Button> : (
    <div className="space-y-4" role="status" aria-label={i18n.t('Loading...')}>
      <div className="w-48 h-9 rounded-sm bg-surface" />
      <div className="h-48 rounded-sm bg-surface" />
    </div>
  )

  // Keep the warning and the typed text until the latest settings arrive.
  if (searches?.reloading && searches.reloading !== settings) setSearches(undefined)

  const sections = {
    delivery: i18n.t('Delivery and returns'), contact: i18n.t('Contact details'),
    social: i18n.t('Social links'), announcement: i18n.t('Announcement bar'),
    homepage: i18n.t('Homepage video'), searches: i18n.t('Popular searches'),
  }
  const deliveryLabels = {
    deliveryFee: i18n.t('Fallback delivery fee (KD)'), freeDeliveryThreshold: i18n.t('Free delivery from (KD, optional)'),
    cashOrderLimit: i18n.t('Cash order limit (KD)'), returnDays: i18n.t('Return window for sealed products (days)'),
  }
  const deliveryKeys = Object.keys(deliveryLabels) as (keyof DeliveryNumbers)[]
  const conflicts = deliveryKeys.filter(key => key in deliveryFrom && settings[key] !== deliveryFrom[key]
    && settings[key] !== (draft[key] === '' ? null : Number(draft[key])))
  if (conflict && !pending && !failed && !conflicts.length) setConflict(false)
  function clearDraft() {
    setDraft({}); setDeliveryFrom({}); setConflict(false); setSearches(undefined)
  }
  function review(current: StoreSettings, keep: boolean) {
    const next = { ...draft }, originals = { ...deliveryFrom }
    for (const key of conflicts) {
      if (keep) Object.assign(originals, { [key]: current[key] })
      else { delete originals[key]; delete next[key] }
    }
    setDeliveryFrom(originals); setDraft(next); setConflict(false)
  }
  const saved = settings.popularSearches ?? []
  const terms = searches?.to ?? saved
  function editTerms(next: typeof terms) {
    const same = !searches?.stale && JSON.stringify(next) === JSON.stringify(saved)
    setSearches(same ? undefined : { from: saved, ...searches, to: next, reloading: undefined })
    setResult(null)
  }
  function field(name: string, saved: string | number | null) {
    return { name, value: draft[name] ?? saved ?? '', onChange: ({ target }: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      edit(name, target.value, saved)
      // Check only what staff change, so an older unfinished text does not block the rest of the section.
      if (section === 'delivery') checkBrackets(target, target.value !== String(saved ?? ''))
    } }
  }
  /** Keeps only the entries that differ from the saved settings. */
  function edit(name: string, value: string, saved: string | number | boolean | null) {
    const next = { ...draft, [name]: value }
    if (typeof saved === 'number' || saved === null) {
      // A focus refresh can change the saved number while staff are still typing.
      const key = name as keyof DeliveryNumbers
      const originals = { [key]: saved, ...deliveryFrom }
      if (saved === originals[key] && value === String(saved ?? '')) { delete next[key]; delete originals[key] }
      setDeliveryFrom(originals)
    } else if (value === String(saved ?? '')) delete next[name]
    setDraft(next)
  }
  function checkBrackets(input: HTMLInputElement | HTMLTextAreaElement | null, check = true) {
    input?.setCustomValidity(check && /[[\]]/.test(input.value) ? i18n.t('Fill in the missing details and remove the [square brackets].') : '')
  }
  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const changes: SettingsPatch = {}
    if (searches) changes.popularSearches = { from: searches.from, to: searches.to.map(({ ar, en }) => ({ ar: ar.trim(), en: en.trim() })) }
    for (const [name, raw] of Object.entries(draft)) {
      const value = raw.trim()
      switch (name) {
        case 'deliveryFee': case 'cashOrderLimit': case 'returnDays': changes[name] = Number(value); break
        case 'freeDeliveryThreshold': changes[name] = value ? Number(value) : null; break
        case 'shipping_ar': case 'shipping_en': (changes.shipping ??= {})[name === 'shipping_ar' ? 'ar' : 'en'] = value; break
        case 'returns_ar': case 'returns_en': (changes.returns ??= {})[name === 'returns_ar' ? 'ar' : 'en'] = value; break
        case 'ar': case 'en':
          if (section === 'delivery') (changes.deliveryEstimate ??= {})[name] = value
          else (changes.announcement ??= {})[name] = value
          break
        case 'enabled': (changes.announcement ??= {}).enabled = value === 'true'; break
        case 'homepageVideoEnabled': changes.homepageVideoEnabled = value === 'true'; break
        case 'link': (changes.announcement ??= {}).link = value; break
        case 'phone': case 'whatsapp': case 'email': case 'instagram': case 'facebook': case 'tiktok': case 'snapchat':
          changes[name] = value
      }
    }
    if (!Object.keys(changes).length || saving || conflict || searches?.stale) return
    if (Object.keys(deliveryFrom).length) changes.deliveryFrom = deliveryFrom
    setSaving(true)
    try { await save(changes); clearDraft(); setResult('saved') }
    catch (error) {
      if (error instanceof HttpError && error.status === 409 && (searches || changes.deliveryFrom)) {
        if (searches) setSearches({ ...searches, stale: true })
        else setConflict(true)
        reload()
      } else setResult('error')
    }
    finally { setSaving(false) }
  }
  const copy = section === 'announcement' ? settings.announcement : settings.deliveryEstimate
  const barOn = section === 'announcement' && (draft.enabled === undefined ? settings.announcement.enabled : draft.enabled === 'true')
  return (
    <form onSubmit={submit} onChange={() => setResult(null)} className="max-w-5xl">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-6">
        <h1 className="font-display text-3xl">{i18n.t('Store settings')}</h1>
        <Button disabled={saving || searches?.stale || conflict || !unsaved}>{saving ? i18n.t('Saving...') : i18n.t('Save section')}</Button>
      </div>
      <div className="grid lg:grid-cols-[12rem_1fr] gap-6">
        <nav className="flex flex-wrap lg:flex-col gap-1 lg:border-e border-border pe-3">
          {Object.entries(sections).map(([key, label]) => (
            <button type="button" key={key} disabled={saving} aria-pressed={key === section}
              className="min-h-11 px-3 text-start rounded-sm hover:bg-surface aria-pressed:bg-primary-dim/30 aria-pressed:text-primary-text"
              onClick={() => { if (key !== section) ask(unsaved, () => { setSection(key); clearDraft(); setResult(null) }) }}>{label}</button>
          ))}
        </nav>
        <fieldset key={section} disabled={saving} className="min-w-0 grid sm:grid-cols-2 gap-4 items-end [&_input]:mt-1">
          {section === 'searches' && <div className="sm:col-span-2 space-y-4">
            <h2 className="text-xl font-display">{sections.searches}</h2>
            <p>{i18n.t('Shoppers see these terms in order when they open search. Add up to 12 terms in both languages.')}</p>
            {searches?.stale && <div role="alert" tabIndex={-1} ref={focusOnMount} className="flex flex-wrap items-center gap-x-3 text-destructive outline-none">
              <p>{i18n.t('Another editor saved changes. Reload to open the latest version.')} {i18n.t('Unsaved changes will be lost.')}</p>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => { setSearches({ ...searches, reloading: settings }); reload() }}>{i18n.t('Reload')}</Button>
            </div>}
            {terms.map((term, i) => <div key={i} className="grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
              {(['ar', 'en'] as const).map(lang => <label key={lang} className="min-w-0 col-start-1 sm:col-auto">
                {lang === 'ar' ? i18n.t('Arabic') : i18n.t('English')} {i + 1}
                <Input lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} required maxLength={60} pattern={visibleText}
                  autoFocus={lang === 'ar' && !term.ar && !term.en}
                  // Staff save the whole list, so an older unfinished term must be fixed too.
                  ref={input => checkBrackets(input)}
                  value={term[lang]} onChange={e => editTerms(terms.map((row, j) => i === j ? { ...row, [lang]: e.target.value } : row))} />
              </label>)}
              <Button type="button" variant="ghost" className="size-11 col-start-2 row-start-1 row-span-2 self-center sm:col-auto sm:row-auto sm:self-end"
                aria-label={i18n.t('Remove term {number}', { number: i + 1 })} onClick={() => {
                  focusAddTerm.current = i === terms.length - 1
                  editTerms(terms.filter((_, j) => j !== i))
                }}>
                <ShopIcon name="remove" />
              </Button>
            </div>)}
            <Button ref={addTerm} type="button" variant="secondary" disabled={terms.length >= 12} onClick={() => editTerms([...terms, { ar: '', en: '' }])}>
              {i18n.t('Add term')}
            </Button>
          </div>}
          {section === 'homepage' && <div className="sm:col-span-2">
            <label className="flex items-center min-h-11 gap-2">
              <input type="checkbox" role="switch" name="homepageVideoEnabled"
                checked={draft.homepageVideoEnabled === undefined ? settings.homepageVideoEnabled : draft.homepageVideoEnabled === 'true'}
                onChange={e => edit('homepageVideoEnabled', String(e.target.checked), settings.homepageVideoEnabled)} />
              {i18n.t('Enable video in the shop')}
            </label>
            <p>{i18n.t('When video is off, shoppers see the poster. Staff can still play the preview.')}</p>
          </div>}
          {section === 'delivery' && <>
            {conflict && <div role="alert" tabIndex={-1} ref={focusOnMount} className="sm:col-span-2 space-y-2 outline-none">
              <p className="text-destructive">{i18n.t('Another editor changed these values. Review them before saving again.')}</p>
              {pending ? i18n.t('Loading...') : failed ? <Button type="button" onClick={reload}>{i18n.t('Retry')}</Button> : <>
                {conflicts.map(key => <p key={key}>{deliveryLabels[key]}: {settings[key] ?? i18n.t('Disabled')}</p>)}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={() => review(settings, false)}>{i18n.t('Use saved values')}</Button>
                  <Button type="button" variant="outline" onClick={() => review(settings, true)}>{i18n.t('Keep my edits')}</Button>
                </div>
              </>}
            </div>}
            {deliveryKeys.map(key => <label key={key}>{deliveryLabels[key]}<Input type="number" required={key !== 'freeDeliveryThreshold'}
              {...key === 'returnDays' ? { min: 1, max: 3650 } : { min: 0, step: 0.001 }} {...field(key, settings[key])} /></label>)}
            <h2 className="sm:col-span-2 text-xl font-display mt-3">{i18n.t('Delivery estimate')}</h2>
          </>}
          {section === 'contact' && <>
            <label>{i18n.t('WhatsApp with country code')}<Input dir="ltr" type="tel" required {...field('whatsapp', settings.whatsapp)} /></label>
            <label>{i18n.t('Phone')}<Input dir="ltr" type="tel" required {...field('phone', settings.phone)} /></label>
            <label>{i18n.t('Email')}<Input dir="ltr" type="email" {...field('email', settings.email)} /></label>
          </>}
          {section === 'social' && <>
            <label>{i18n.t('Instagram')}<Input dir="ltr" type="url" required {...field('instagram', settings.instagram)} /></label>
            <label>{i18n.t('TikTok')}<Input dir="ltr" type="url" required {...field('tiktok', settings.tiktok)} /></label>
            <label>{i18n.t('Facebook')}<Input dir="ltr" type="url" required {...field('facebook', settings.facebook)} /></label>
            <label>{i18n.t('Snapchat')}<Input dir="ltr" type="url" required {...field('snapchat', settings.snapchat)} /></label>
          </>}
          {section === 'announcement' && <>
            <label className="flex items-center min-h-11 gap-2"><input name="enabled" type="checkbox" checked={barOn} onChange={e => edit('enabled', String(e.target.checked), settings.announcement.enabled)} />{i18n.t('Show announcement')}</label>
            <label>{i18n.t('Link (optional)')}<Input dir="ltr" {...field('link', settings.announcement.link)} /></label>
          </>}
          {(section === 'delivery' || section === 'announcement') && (['ar', 'en'] as const).map(lang => {
            // Turning the bar on shows both texts to shoppers.
            const check = draft[lang] !== undefined || draft.enabled === 'true', needed = section === 'delivery' || barOn
            return <label key={lang}>{lang === 'ar' ? i18n.t('Arabic') : i18n.t('English')}<Input dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} maxLength={240}
              required={needed} pattern={check ? `${needed ? '' : '\\s*|'}${visibleText}` : undefined}
              ref={section === 'announcement' ? input => checkBrackets(input, check) : undefined}
              {...field(lang, copy[lang])} /></label>
          })}
          {section === 'delivery' && (['shipping', 'returns'] as const).map(key => {
            const title = key === 'shipping' ? i18n.t('Shipping') : i18n.t('Returns and exchanges')
            return <div key={key} className="sm:col-span-2 grid sm:grid-cols-2 gap-4" onFocus={event => { if (tabbing.current) showField(event) }}>
              <label>{i18n.t('{field} (AR)', { field: title })}<Textarea dir="rtl" lang="ar" rows={3} maxLength={4000} {...field(`${key}_ar`, settings[key]?.ar)} /></label>
              <label>{i18n.t('{field} (EN)', { field: title })}<Textarea dir="ltr" lang="en" rows={3} maxLength={4000} {...field(`${key}_en`, settings[key]?.en)} /></label>
            </div>
          })}
          {result === 'saved' && <p role="status">{i18n.t('Settings saved')}</p>}
          {result === 'error' && <p className="sm:col-span-2 text-destructive" role="alert">{i18n.t('Could not save this section. Check the fields and try again.')}</p>}
        </fieldset>
      </div>
      {dialog}
    </form>
  )
}
