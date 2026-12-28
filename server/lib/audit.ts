import { getDb } from '../db/index.js'

export function auditPricing(actor: number, type: 'sale' | 'discount_code' | 'partner', id: number, action: string, details?: object) {
  getDb().prepare(`INSERT INTO admin_audit (admin_id, action, target_type, target_id, details)
    VALUES (?, ?, ?, ?, ?)`).run(actor, `${type}_${action}`, type, id, details ? JSON.stringify(details) : null)
}

/** Call inside the transaction that saves the prices, so neither is kept without the other. */
export function auditPrices(actor: number, type: 'product' | 'product_variant', id: number, before: Record<string, unknown> | null, after: Record<string, unknown>) {
  const changes = (['price', 'wholesale_price'] as const)
    .map(field => [field, { from: before?.[field] ?? null, to: after[field] ?? null }] as const)
    .filter(([, { from, to }]) => from !== to)
  if (changes.length) getDb().prepare(`INSERT INTO admin_audit (admin_id, action, target_type, target_id, details)
    VALUES (?, 'price_change', ?, ?, ?)`).run(actor, type, id, JSON.stringify(Object.fromEntries(changes)))
}

export function auditStaff(actor: number, id: number, action: 'staff_create' | 'staff_update' | 'staff_reset_password' | 'staff_revoke_sessions' | 'owner_change_password', details?: object) {
  getDb().prepare(`INSERT INTO admin_audit (admin_id, action, target_type, target_id, details)
    VALUES (?, ?, 'staff', ?, ?)`).run(actor, action, id, details ? JSON.stringify(details) : null)
}

export function auditDocuments(actor: number, type: 'product_document' | 'product', id: number, action: string, details?: object) {
  getDb().prepare(`INSERT INTO admin_audit (admin_id, action, target_type, target_id, details)
    VALUES (?, ?, ?, ?, ?)`).run(actor, `documents_${action}`, type, id, details ? JSON.stringify(details) : null)
}

export function auditLibrary(actor: number, id: number, action: 'create' | 'edit' | 'publish' | 'unpublish' | 'replace_file' | 'reorder' | 'delete', details?: object) {
  getDb().prepare(`INSERT INTO admin_audit (admin_id, action, target_type, target_id, details)
    VALUES (?, ?, 'library_book', ?, ?)`).run(actor, `library_${action}`, id, details ? JSON.stringify(details) : null)
}

export function logAdminAction(adminId: number, action: string, targetType: string, targetId: number, details?: Record<string, unknown>): void {
  try {
    const db = getDb()
    db.prepare(
      'INSERT INTO admin_audit (admin_id, action, target_type, target_id, details, created_at) VALUES (?, ?, ?, ?, ?, datetime(\'now\'))'
    ).run(adminId, action, targetType, targetId, details ? JSON.stringify(details) : null)
  } catch {
    // audit table may not exist yet — non-fatal
  }
}
