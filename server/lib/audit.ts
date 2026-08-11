import { getDb } from '../db/index.js'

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

export function logRefund(orderId: number, adminId: number, amount: number, gatewayResponse?: unknown): void {
  try {
    const db = getDb()
    db.prepare(
      'INSERT INTO refund_audit (order_id, admin_id, amount, gateway_response, created_at) VALUES (?, ?, ?, ?, datetime(\'now\'))'
    ).run(orderId, adminId, amount, gatewayResponse ? JSON.stringify(gatewayResponse) : null)
  } catch {
    // non-fatal
  }
}
