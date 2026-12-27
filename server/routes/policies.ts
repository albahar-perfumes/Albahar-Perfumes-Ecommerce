import { Router, type Request, type Response } from 'express'
import { z } from 'zod'
import { getDb } from '../db/index.js'
import type { Bilingual } from '../lib/homepage.js'
import {
  fillPolicy, policyKey, policyProblem, policySlugs, validPolicyHtml,
  type PolicyEditor, type PolicyPage, type PolicyProblem, type PolicySlug,
} from '../lib/policies.js'
import { shopSettings } from '../lib/settings.js'
import { requirePermission } from '../middleware/auth.js'

const html = z.string().refine(validPolicyHtml)
const content = z.object({ ar: html, en: html }).strict() satisfies z.ZodType<Bilingual>
const sections = z.tuple([z.object({ type: z.literal('rich-text'), hidden: z.literal(false), content }).strict()])
const revision = z.number().int().nonnegative()
const edit = z.object({ revision, content }).strict()
const command = z.object({ revision }).strict()

type Row = {
  slug: string; revision: number
  draft: string | null; updated_by: number | null; updated_at: string | null
  published: string | null; published_by: number | null; published_at: string | null
}
const isPolicy = (slug: unknown): slug is PolicySlug => policySlugs.some(policy => policy === slug)
function readPolicy(slug: PolicySlug) {
  return getDb().prepare("SELECT * FROM pages WHERE kind='policy' AND slug=?").get(policyKey(slug)) as Row
}
export function livePolicies() {
  const live = getDb().prepare("SELECT slug FROM pages WHERE kind='policy' AND published IS NOT NULL").pluck().all()
  return policySlugs.filter(slug => live.includes(policyKey(slug)))
}
// Check stored text again, because it is sent to shoppers as HTML.
function readContent(json: string | null) { return json ? sections.parse(JSON.parse(json))[0].content : null }

/** The published policy with the current store settings, or null for an unknown address. */
export function policyPage(slug: string): PolicyPage | null {
  if (!isPolicy(slug)) return null
  const row = readPolicy(slug), published = readContent(row.published), settings = shopSettings()
  return { slug, live: livePolicies(), publishedAt: row.published_at, html: published && {
    ar: fillPolicy(published.ar, settings, 'ar'), en: fillPolicy(published.en, settings, 'en'),
  } }
}

function stamp(id: number | null, at: string | null) {
  if (!id || !at) return null
  const names = getDb().prepare('SELECT name_ar, name_en FROM users WHERE id=?').get(id) as { name_ar: string; name_en: string }
  return { ...names, id, at }
}
function editor(slug: PolicySlug): PolicyEditor {
  const row = readPolicy(slug)
  return {
    slug, revision: row.revision, draft: readContent(row.draft), published: readContent(row.published),
    updated: stamp(row.updated_by, row.updated_at), publishedBy: stamp(row.published_by, row.published_at),
  }
}

const missing = { ok: false, error: 'Policy not found' }
export const policies = Router()
policies.get('/policies/:slug', (req, res) => {
  const data = policyPage(req.params.slug)
  res.set('Cache-Control', 'no-store')
  if (!data) return void res.status(404).json(missing)
  res.json({ ok: true, data })
})

const manage = requirePermission('manage_pages_and_content')
export const adminPolicies = Router()
adminPolicies.get('/policies', manage, (_req, res) => {
  res.set('Cache-Control', 'private, no-store').json({ ok: true, data: policySlugs.map(editor) })
})

/** Runs one change, unless someone else changed the page first. A problem explains why the page cannot be published. */
function change(req: Request, res: Response, revision: number, run: (slug: PolicySlug, row: Row, staff: number) => PolicyProblem | null) {
  const { slug } = req.params
  if (!isPolicy(slug)) return void res.status(404).json(missing)
  const { status, body } = getDb().transaction(() => {
    const row = readPolicy(slug)
    if (row.revision !== revision) return { status: 409, body: { ok: false, error: 'Page has changed' } }
    const problem = run(slug, row, req.user!.id)
    if (problem) return { status: 422, body: { ok: false, error: 'Finish this page before publishing it', data: problem } }
    return { status: 200, body: { ok: true, data: editor(slug) } }
  }).immediate()
  res.status(status).set('Cache-Control', 'private, no-store').json(body)
}
const invalid = { ok: false, error: 'Invalid policy text' }

for (const action of ['draft', 'publish'] as const) {
  adminPolicies.post(`/policies/:slug/${action}`, manage, (req, res) => {
    const parsed = edit.safeParse(req.body)
    if (!parsed.success) return void res.status(422).json(invalid)
    const { content } = parsed.data
    change(req, res, parsed.data.revision, (slug, row, staff) => {
      const db = getDb(), now = new Date().toISOString()
      const json = JSON.stringify([{ type: 'rich-text', hidden: false, content }])
      if (action === 'draft') {
        db.prepare('UPDATE pages SET draft=?, updated_by=?, updated_at=?, revision=revision+1 WHERE slug=?').run(json, staff, now, row.slug)
        return null
      }
      const problem = policyProblem(content, [...livePolicies(), slug], shopSettings())
      if (problem) return problem
      db.prepare(`UPDATE pages SET published=?, published_by=?, published_at=?, revision=revision+1,
        draft=NULL, updated_by=NULL, updated_at=NULL WHERE slug=?`).run(json, staff, now, row.slug)
      db.prepare(`INSERT INTO admin_audit (admin_id, action, target_type, target_id, details)
        VALUES (?, 'publish_policy', 'page', (SELECT rowid FROM pages WHERE slug=?), ?)`)
        .run(staff, row.slug, JSON.stringify({ slug, revision: row.revision + 1 }))
      return null
    })
  })
}
adminPolicies.post('/policies/:slug/discard', manage, (req, res) => {
  const parsed = command.safeParse(req.body)
  if (!parsed.success) return void res.status(422).json(invalid)
  change(req, res, parsed.data.revision, (_slug, row) => {
    // Without a published version, discarding would leave staff with nothing to edit.
    if (!row.published) return { reason: 'empty' }
    getDb().prepare('UPDATE pages SET draft=NULL, updated_by=NULL, updated_at=NULL, revision=revision+1 WHERE slug=?').run(row.slug)
    return null
  })
})
