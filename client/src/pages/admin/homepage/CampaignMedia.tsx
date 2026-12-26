import { useContext, useRef, useState } from 'react'
import { i18n } from '@lingui/core'
import { useLingui } from '@lingui/react'
import { useAuth } from '../../../contexts/AuthContext'
import { useSettings } from '../../../contexts/SettingsContext'
import { can } from '../../../lib/types'
import { houseFilm, houseHero, type HeroCrop, type HomeHero, type HomeSection } from '../../../lib/api/homepage'
import { Pair } from './CampaignCopy'
import { InvalidField } from './sections'

export type Slot = 'desk' | 'mobile'
export type FileKind = 'poster' | 'video'
export type Language = 'ar' | 'en'

export function Choice<T extends string>({ options, value, select, label }: {
  options: [T, string][]; value: T; select: (value: T) => void; label?: string
}) {
  return <div className="he-choice" role={label && 'group'} aria-label={label} tabIndex={label ? -1 : undefined}>
    {options.map(([id, text]) => <button type="button" key={id} aria-pressed={value === id}
      onClick={() => select(id)}>{text}</button>)}
  </div>
}

function Slider({ id, label, value, change, min = 0, max = 100 }: {
  id: string; label: string; value: number; change: (value: number) => void; min?: number; max?: number
}) {
  return <div className="he-slider">
    <label htmlFor={id}>{label}</label><output aria-hidden="true" htmlFor={id}>{value}%</output>
    <input type="range" id={id} min={min} max={max} value={value} aria-valuetext={`${value}%`}
      onChange={e => change(e.target.valueAsNumber)} />
  </div>
}

function FilePicker({ kind, crop, slot, film, choose, remove, illustration }: {
  kind: FileKind; crop: HeroCrop; slot: Slot; film: boolean
  choose: (file: File, kind: FileKind) => void; remove?: () => void; illustration?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const video = kind === 'video'
  const name = video ? i18n.t('Video file') : film ? i18n.t('Poster and fallback') : slot === 'mobile' ? i18n.t('Phone image') : i18n.t('Desktop image')
  const verb = crop[kind] ? i18n.t('Replace') : i18n.t('Choose')
  const source = crop.poster?.url ?? (illustration ? null : slot === 'mobile' ? '/g1/portrait.webp' : '/g1/horizon.webp')
  const description = video ? crop.video ? i18n.t('Silent video') : i18n.t('No video selected')
    : crop.poster ? `${crop.poster.width} × ${crop.poster.height} px` : !source ? i18n.t('No image selected') : slot === 'mobile' ? '801 × 1068 px' : '4400 × 1000 px'
  const id = `he-${slot}-${kind}`
  const invalid = useContext(InvalidField)
  return <div className="he-file">
    {!video && source && <img alt="" src={source} width="50" height="50" />}
    <div><strong>{name}</strong><small dir="auto" id={`${id}-name`}>{description}</small></div>
    <button type="button" name={id} ref={button} className="he-outline" aria-label={`${verb} ${name}`}
      aria-invalid={invalid === id || undefined} aria-describedby={`${id}-name`} onClick={() => input.current?.click()}>{verb}</button>
    <input ref={input} type="file" name={kind} hidden accept={video ? 'video/mp4,video/webm' : 'image/jpeg,image/png,image/webp'}
      onChange={e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        button.current?.focus({ preventScroll: true })
        if (file) choose(file, kind)
      }} />
    {crop[kind] && remove && <button type="button" className="he-text" aria-label={`${i18n.t('Remove')} ${name}`}
      onClick={() => { remove(); button.current?.focus({ preventScroll: true }) }}>{i18n.t('Remove')}</button>}
  </div>
}

export function SectionImages({ section, change, choose }: {
  section: Extract<HomeSection, { type: 'banner' | 'text-image' }>; change: (section: HomeSection) => void
  choose: (file: File, slot: Slot) => void
}) {
  const { i18n } = useLingui()
  return <>{(['desk', 'mobile'] as const).map(slot => {
    const image = section.content[slot]
    return <div key={slot} className="he-group">
      <FilePicker kind="poster" film={false} slot={slot} crop={{ ...houseHero.desk, poster: image }} illustration
        choose={file => choose(file, slot)} remove={slot === 'mobile' ? () => {
          const next = structuredClone(section); next.content.mobile = null; change(next)
        } : undefined} />
      {image ? <Pair name={`alt-${slot}`} label={i18n.t('Image description')} limit={160} value={image.alt} change={alt => {
        const next = structuredClone(section); next.content[slot] = { ...image, alt }; change(next)
      }} /> : slot === 'mobile' && <p>{i18n.t('Uses the desktop image until you choose a phone image.')}</p>}
    </div>
  })}<p>{i18n.t('JPG, PNG or WebP, up to 8 MB')}</p></>
}

function VideoSetting() {
  const { settings, save, reload, failed } = useSettings()
  const { user } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  if (!settings) return failed ? <button type="button" className="he-text" onClick={reload}>{i18n.t('Retry')}</button> : null
  const enabled = settings.homepageVideoEnabled
  return <>
    {can(user, 'edit_store_settings') && <label className="he-setting"><span>{i18n.t('Enable video in the shop')}</span>
      <input type="checkbox" role="switch" checked={enabled} disabled={busy} onChange={async e => {
        setBusy(true); setError(false)
        try { await save({ homepageVideoEnabled: e.target.checked }) }
        catch { setError(true); reload() }
        finally { setBusy(false) }
      }} />
    </label>}
    {error && <p role="alert">{i18n.t('Could not update the video setting. Try again.')}</p>}
    <p>{enabled ? i18n.t('Tap to play on phones. On desktop the film plays once, muted.')
      : i18n.t('When video is off, shoppers see the poster. Staff can still play the preview.')}
      {' '}{can(user, 'edit_store_settings') && i18n.t('This switch updates the shop immediately.')}</p>
  </>
}

export function CampaignMedia({ hero, change, slot, select, reset, choose, photoOnly }: {
  hero: HomeHero; photoOnly?: boolean; change: (hero: HomeHero) => void; slot: Slot; select: (slot: Slot) => void
  reset: (hero: HomeHero) => void; choose: (file: File, kind: FileKind) => void
}) {
  useLingui()
  const crop = hero[slot] ?? hero.desk
  const alt = { ar: hero.ar.alt, en: hero.en.alt }
  const film = hero.kind === 'video'
  const editCrop = (changes: Partial<HeroCrop>) => change({ ...hero, [slot]: { ...crop, ...changes } })
  function switchMode(kind: HomeHero['kind']) {
    if (kind === hero.kind) return
    change(kind === 'video' ? { ...hero, kind } : {
      ...hero, kind, desk: { ...hero.desk, video: null }, mobile: hero.mobile && { ...hero.mobile, video: null },
    })
  }
  return <>
    <section className="he-group">
      <h2>{i18n.t('Main campaign')}</h2>
      {!photoOnly && <>
        <Choice options={[[ 'still', i18n.t('Photo') ], [ 'video', i18n.t('Video') ]]} value={hero.kind} select={switchMode} />
        <VideoSetting />
      </>}
      <div className="he-links">
        {!photoOnly && <button type="button" className="he-text" onClick={() => reset(houseFilm)}>{i18n.t('Try the Saffron film')}</button>}
        <button type="button" className="he-text" onClick={() => reset(houseHero)}>{i18n.t('Original photo')}</button>
      </div>
    </section>
    <section className="he-group">
      <label className="he-setting"><span>{i18n.t('Separate phone media')}</span>
        <input type="checkbox" role="switch" checked={!!hero.mobile} onChange={e => {
          const separate = e.target.checked
          change({ ...hero, mobile: separate ? { ...hero.desk, video: null, alt } : null })
          select(separate ? 'mobile' : 'desk')
        }} />
      </label>
      {hero.mobile ? <Choice options={[[ 'desk', i18n.t('Desktop file') ], [ 'mobile', i18n.t('Phone file') ]]} value={slot} select={select} />
        : <p>{hero.desk.poster ? i18n.t('One file serves both screen sizes.') : i18n.t('The original phone image is 801 × 1068 px.')}</p>}
      {film && <FilePicker kind="video" film slot={slot} crop={crop} choose={choose} remove={() => editCrop({ video: null })} />}
      <FilePicker kind="poster" film={film} slot={slot} crop={crop} choose={choose}
        remove={crop.video ? undefined : () => slot === 'desk' ? reset(houseHero) : editCrop({ ...hero.desk, video: null, alt })} />
      <Pair name={`alt-${slot}`} label={i18n.t('Image description')} limit={160} value={slot === 'mobile' ? crop.alt ?? alt : alt}
        change={value => slot === 'mobile' ? editCrop({ alt: value }) : change({ ...hero,
          ar: { ...hero.ar, alt: value.ar }, en: { ...hero.en, alt: value.en },
        })} />
      <p>{film && <>{i18n.t('MP4 or WebM, up to 40 MB, 1 to 60 seconds')}<br /></>}{i18n.t('JPG, PNG or WebP, up to 8 MB')}</p>
      {film && <p>{i18n.t('Choosing a video creates a poster. You can replace it afterwards.')}</p>}
      {film && slot === 'mobile' && <p>{i18n.t('Leave the phone video empty to show the poster only.')}</p>}
      {crop.poster && <>
        <Slider id="horizontal" label={i18n.t('Horizontal focus')} value={crop.x} change={x => editCrop({ x })} />
        <Slider id="vertical" label={i18n.t('Vertical focus')} value={crop.y} change={y => editCrop({ y })} />
      </>}
      <Slider id="shade" min={66} max={96} label={i18n.t('Shading behind text')} value={hero.shade} change={shade => change({ ...hero, shade })} />
    </section>
  </>
}
