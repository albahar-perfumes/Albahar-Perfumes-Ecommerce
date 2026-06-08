export function sanitizeSearchQuery(q: string): string {
  return q.replace(/[^\w\s\u0600-\u06FF\u00C0-\u024F]/g, ' ').trim()
}
