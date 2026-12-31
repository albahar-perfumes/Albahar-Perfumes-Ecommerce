import type { Bilingual } from './homepage.js'
import { finished, visible } from './settingTexts.js'

export const policySlugs = ['shipping', 'international', 'returns', 'privacy', 'terms'] as const
export type PolicySlug = typeof policySlugs[number]
/** The policy's name in the pages table. No campaign link can hold a colon, so /p/returns can still be a campaign. */
export const policyKey = (slug: PolicySlug) => `policy:${slug}`

export const policyTitles: Record<PolicySlug, Bilingual> = {
  shipping: { ar: 'الشحن والتوصيل', en: 'Shipping' },
  international: { ar: 'الشحن الدولي والإرجاع', en: 'International shipping and returns' },
  returns: { ar: 'الإرجاع', en: 'Returns' },
  privacy: { ar: 'سياسة الخصوصية', en: 'Privacy policy' },
  terms: { ar: 'الشروط والأحكام', en: 'Terms and conditions' },
}

/** What shoppers receive. `html` is null until staff publish the page. The first Returns text has no publication date. */
export type PolicyPage = { slug: PolicySlug; html: Bilingual | null; publishedAt: string | null; live: PolicySlug[] }
/** The policies with a public address. Terms and privacy show the store's earlier texts until staff publish them. */
export const publicPolicies = (live: readonly PolicySlug[]) => policySlugs.filter(slug => slug === 'terms' || slug === 'privacy' || live.includes(slug))
type Stamp = { id: number; name_ar: string; name_en: string; at: string }
export type PolicyEditor = {
  slug: PolicySlug
  revision: number
  /** Stored text, with store settings as {placeholders}. */
  draft: Bilingual | null
  published: Bilingual | null
  updated: Stamp | null
  publishedBy: Stamp | null
}

/**
 * Why a page cannot be published. `estimate` means that the delivery estimate in Store settings is unfinished.
 * `link` names the unpublished policy that the text links to.
 */
export type PolicyProblem = { reason: 'empty' | 'gap' | 'setting' | 'estimate' } | { reason: 'link'; slug: PolicySlug }

export const policyLimit = 60_000
export const policySettings = ['deliveryEstimate', 'cashOrderLimit', 'returnDays', 'phone'] as const
export type PolicySetting = typeof policySettings[number]
export type PolicyValues = { deliveryEstimate: Bilingual; cashOrderLimit: number; returnDays: number; phone: string }

export const policyLink = /^(?:\/(?!\/)|(?:https:\/\/|mailto:|tel:)(?=.))[^\s"<>\\{}[\]]*$/

// The whole text must match this exact form: headings, paragraphs and bulleted lists, with bold text and links inside
// them. Anything else is refused, not cleaned, so no other tag or attribute can reach a shopper.
// Each step reads one character or one tag, so a long text cannot make the match slow.
// Links hold no {settings} or [missing details], because those are only filled in or checked in the visible text.
const char = '(?:[^<>&]|&(?:amp|lt|gt);)'
const bold = `<strong>${char}+</strong>`
const link = `<a href="(?:/(?!/)|(?:https://|mailto:|tel:)(?!"))(?:[^\\s"<>&\\\\{}[\\]]|&amp;)*">(?:${char}|${bold})+</a>`
const inline = `(?:${char}|${bold}|${link})+`
const grammar = new RegExp(`^(?:<h2>${char}+</h2>|<p>${inline}</p>|<ul>(?:<li>${inline}</li>)+</ul>)*$`)

export function safePolicyHtml(html: string) { return grammar.test(html) }
export function validPolicyHtml(html: string) { return html.length <= policyLimit && safePolicyHtml(html) }

export function escapeText(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
export function policyText(html: string) {
  return html.replace(/<\/(?:h2|p|li)>/g, ' ').replace(/<[^>]*>/g, '')
    .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&').trim()
}

export const isSetting = (name: string): name is PolicySetting => policySettings.some(key => key === name)

/** The policy that a store address opens, in any spelling that the server redirects. */
function linkedPolicy(address: string) {
  try {
    const path = decodeURIComponent(new URL(address, 'https://shop.invalid').pathname).replace(/^\/+|\/+$/g, '').toLowerCase()
    return policySlugs.find(slug => slug === path)
  } catch { return undefined }
}

/** Finds what staff must still fix. `live` holds the published policies, including the one being published. */
export function policyProblem(content: Bilingual, live: readonly PolicySlug[], values: PolicyValues): PolicyProblem | null {
  for (const lang of ['ar', 'en'] as const) {
    const html = content[lang], text = policyText(html)
    if (!visible(text)) return { reason: 'empty' }
    if (/[[\]]/.test(text)) return { reason: 'gap' }
    // Look at the tags too. A name split by bold text would never be filled in.
    if (/[{}]/.test(html.replace(/\{(\w+)\}/g, (all, name: string) => isSetting(name) ? '' : all))) return { reason: 'setting' }
    // An unfinished estimate is empty for staff who cannot edit the store settings.
    if (html.includes('{deliveryEstimate}') && !finished(values.deliveryEstimate[lang])) return { reason: 'estimate' }
    for (const [, address] of html.matchAll(/href="(\/[^"]*)"/g)) {
      const slug = linkedPolicy(address)
      if (slug && !publicPolicies(live).includes(slug)) return { reason: 'link', slug }
    }
  }
  return null
}

/** Adds an address to every heading, for the contents list. */
export function policyParts(html: string) {
  const headings: { id: string; text: string }[] = []
  return { headings, html: html.replace(/<h2>(.*?)<\/h2>/gs, (_all, inner: string) => {
    const id = `part-${headings.length + 1}`
    headings.push({ id, text: policyText(inner) })
    return `<h2 id="${id}" tabindex="-1">${inner}</h2>`
  }) }
}

/**
 * The first full sentence of the page, cut at a word, for search results. A short line such as a date comes second.
 * Empty if the page shows no words, for example because its only store setting is unfinished.
 */
export function policyDescription(html: string) {
  const lines = (html.match(/<p>.*?<\/p>/gs) ?? []).map(policyText).filter(visible)
  const text = lines.find(line => line.length > 40) ?? lines[0] ?? policyText(html)
  if (!visible(text)) return ''
  return text.length > 160 ? `${text.slice(0, 160).replace(/\s+\S*$/, '')}…` : text
}

export function settingText(name: PolicySetting, values: PolicyValues, lang: keyof Bilingual) {
  const value = values[name]
  if (typeof value === 'number') return value.toLocaleString(lang === 'ar' ? 'ar-KW-u-nu-arab' : 'en-GB', { maximumFractionDigits: 3 })
  return typeof value === 'string' ? value : value[lang]
}

/** Puts the current store settings into the text. The values are escaped, because staff type them. */
export function fillPolicy(html: string, values: PolicyValues, lang: keyof Bilingual) {
  return html.replace(/\{(\w+)\}/g, (all, name: string) => isSetting(name) ? `<bdi>${escapeText(settingText(name, values, lang))}</bdi>` : all)
}
