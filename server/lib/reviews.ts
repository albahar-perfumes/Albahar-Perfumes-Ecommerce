import { getDb } from '../db/index.js'
import { reviewerName } from './reviewerName.js'

type ReviewRow = { id: number; product_id: number; rating: number; comment: string | null; created_at: string; account_ar: string; account_en: string }

// Anyone can read this list. Name each column so account details never reach it.
export function readReviews(productId?: number) {
  const db = getDb()
  let sql = `
    SELECT r.id, r.product_id, r.rating, r.comment, r.created_at, u.name_ar AS account_ar, u.name_en AS account_en
    FROM reviews r
    JOIN users u ON u.id = r.user_id
    WHERE r.approved = 1
  `
  const params: unknown[] = []

  if (productId !== undefined) {
    sql += ' AND r.product_id = ?'
    params.push(productId)
  }

  sql += ' ORDER BY r.created_at DESC, r.id DESC LIMIT 20'

  const rows = db.prepare(sql).all(...params) as ReviewRow[]
  return rows.map(({ account_ar, account_en, ...review }) => {
    const ar = reviewerName(account_ar), en = reviewerName(account_en)
    return { ...review, name: { ar: ar ?? en, en: en ?? ar } }
  })
}
