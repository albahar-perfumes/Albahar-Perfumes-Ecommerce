import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { getDb } from '../db/index.js'
import { bracketless, finished, shopTexts, visible } from './settingTexts.js'

const money = z.number().min(0).max(999999).multipleOf(0.001)
const phone = z.string().trim().regex(/^\+?[1-9]\d{7,14}$/)
const social = z.string().trim().max(1024).url().regex(/^https:\/\//i)
const text = z.string().trim().min(1).max(240)
const estimate = text.refine(bracketless).refine(visible)
const term = z.string().trim().min(1).max(60).regex(/[^\s\p{Cf}]/u)
// New texts follow the rule that decides what shoppers see, so a save never reports success for a text the shop then hides.
const finishedTerm = term.refine(finished)
const finishedAnnouncement = text.refine(finished).or(z.literal(''))
const policyText = z.string().trim().max(4000)
const policy = z.object({ ar: policyText, en: policyText }).strict()
const finishedPolicy = policyText.refine(bracketless)
const policyPatch = z.object({ ar: finishedPolicy, en: finishedPolicy }).strict().partial().refine(p => Object.keys(p).length > 0)
const announcement = z.object({
  enabled: z.boolean(), ar: text.or(z.literal('')), en: text.or(z.literal('')),
  link: z.union([z.literal(''), social, z.string().max(1024).regex(/^\/(?!\/)[^\s\\]*$/)]),
}).strict()

// Only these keys can be read publicly or written through the settings form.
const publicSettings = z.object({
  whatsapp: phone.transform(n => n.replace(/^\+/, '')), phone, email: z.string().trim().max(254).email().or(z.literal('')),
  instagram: social, facebook: social, snapchat: social, tiktok: social,
  deliveryFee: money, freeDeliveryThreshold: money.nullable(), cashOrderLimit: money,
  returnDays: z.number().int().min(1).max(3650),
  homepageVideoEnabled: z.boolean(),
  popularSearches: z.array(z.object({ ar: term, en: term }).strict()).max(12),
  deliveryEstimate: z.object({ ar: text, en: text }).strict(),
  shipping: policy, returns: policy,
  announcement: announcement.refine(a => !a.enabled || (a.ar && a.en)),
})
const deliveryNumbers = publicSettings.pick({ deliveryFee: true, freeDeliveryThreshold: true, cashOrderLimit: true, returnDays: true })
const deliveryKeys = deliveryNumbers.keyof().options
export const settingsPatch = publicSettings.extend({
  deliveryFrom: deliveryNumbers.partial().strict().refine(p => Object.keys(p).length > 0),
  announcement: announcement.extend({ ar: finishedAnnouncement, en: finishedAnnouncement }).partial().refine(p => Object.keys(p).length > 0),
  // Staff save the whole list, so `from` is the list their form started with.
  popularSearches: z.object({
    from: publicSettings.shape.popularSearches, to: z.array(z.object({ ar: finishedTerm, en: finishedTerm }).strict()).max(12),
  }).strict(),
  deliveryEstimate: z.object({ ar: estimate, en: estimate }).strict().partial().refine(p => Object.keys(p).length > 0),
  shipping: policyPatch, returns: policyPatch,
}).partial().strict().refine(p => Object.keys(p).length > 0)
  // Older clients omit deliveryFrom. Otherwise require exactly the numbers being saved, including a null threshold.
  .refine(({ deliveryFrom, ...patch }) => !deliveryFrom || deliveryKeys.every(key => (key in patch) === (key in deliveryFrom)))
type Settings = z.infer<typeof publicSettings>
type Db = ReturnType<typeof getDb>
const cache = new WeakMap<Db, Settings>()

export function seedSettings(db: Db) {
  const whatsapp = publicSettings.shape.whatsapp.safeParse(process.env.VITE_WHATSAPP_NUMBER).data ?? '96597266637'
  const fee = Number(process.env.VITE_DELIVERY_FEE?.trim() || process.env.DELIVERY_FEE?.trim() || 3)
  const defaults: Settings = {
    whatsapp, phone: `+${whatsapp}`, email: '',
    tiktok: 'https://www.tiktok.com/@albaharcompany', instagram: 'https://www.instagram.com/albaharperfumes/',
    facebook: 'https://www.facebook.com/AlBaharPerfumes78/', snapchat: 'https://www.snapchat.com/@albaharscent',
    deliveryFee: money.safeParse(fee).data ?? 3, freeDeliveryThreshold: null, cashOrderLimit: 100, returnDays: 14,
    deliveryEstimate: { ar: 'التوصيل خلال ٢٤ ساعة', en: 'Delivery within 24 hours' },
    shipping: { ar: '', en: '' }, returns: { ar: '', en: '' },
    homepageVideoEnabled: false,
    popularSearches: [
      { ar: 'مسك الزعفران', en: 'Saffron Musk' }, { ar: 'دهن العود', en: 'Oud oils' },
      { ar: 'سيجنتشر', en: 'Signature' }, { ar: 'مجموعة ديسكفري', en: 'Discovery Set' },
      { ar: 'دهن الورد', en: 'Rose oil' },
    ],
    announcement: { enabled: false, ar: '', en: '', link: '' },
  }
  const seed = db.prepare('INSERT OR IGNORE INTO store_settings (key, value) VALUES (?, ?)')
  for (const [key, value] of Object.entries(defaults)) seed.run(key, JSON.stringify(value))
}

/** The settings as staff saved them. A text from before the bracket check can still be unfinished. */
export function getSettings() {
  const db = getDb()
  const cached = cache.get(db)
  if (cached) return cached
  const rows = db.prepare('SELECT key, value FROM store_settings').all() as { key: string; value: string }[]
  const settings = publicSettings.parse(Object.fromEntries(rows.filter(r => Object.hasOwn(publicSettings.shape, r.key))
    .map(r => [r.key, JSON.parse(r.value)])))
  cache.set(db, settings)
  return settings
}

/** The settings for shoppers. An unfinished text is empty. */
export function shopSettings(): Settings { return shopTexts(getSettings()) }

/** Returns the saved settings, 400 for invalid changes or 409 for a stale edit. */
export function saveSettings({ popularSearches: searches, deliveryFrom, ...others }: z.infer<typeof settingsPatch>, staffId: number) {
  const db = getDb()
  const changes = { ...others, ...(searches && { popularSearches: searches.to }) }
  const saved = db.transaction(() => {
    cache.delete(db)
    const current = getSettings()
    // A retry after a lost answer is safe if the requested value is already saved.
    if (searches && ![searches.from, searches.to].some(list => isDeepStrictEqual(list, current.popularSearches))) return 409
    if (deliveryFrom && deliveryKeys.some(key => key in deliveryFrom && current[key] !== deliveryFrom[key] && current[key] !== changes[key])) return 409
    const merged = publicSettings.safeParse({ ...current, ...changes,
      announcement: { ...current.announcement, ...changes.announcement },
      deliveryEstimate: { ...current.deliveryEstimate, ...changes.deliveryEstimate },
      shipping: { ...current.shipping, ...changes.shipping },
      returns: { ...current.returns, ...changes.returns },
    })
    if (!merged.success) return 400
    // Turning the bar on publishes the saved texts too. Other changes leave an older unfinished text for staff to fix later.
    const { ar, en } = merged.data.announcement
    if (changes.announcement?.enabled && !(finished(ar) && finished(en))) return 400
    const write = db.prepare('UPDATE store_settings SET value = ? WHERE key = ?')
    for (const key of Object.keys(changes) as (keyof Settings)[]) write.run(JSON.stringify(merged.data[key]), key)
    db.prepare(`INSERT INTO admin_audit (admin_id, action, target_type, target_id, details)
      VALUES (?, 'edit_store_settings', 'store_settings', 1, ?)`).run(staffId, JSON.stringify(changes))
    return merged.data
  }).immediate()
  if (typeof saved === 'object') cache.set(db, saved)
  return saved
}
