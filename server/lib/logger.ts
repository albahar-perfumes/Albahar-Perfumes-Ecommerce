import { randomBytes } from 'node:crypto'

const REDACTABLE = ['sig', 'token', 'password', 'secret', 'authorization', 'x-armada-webhook-secret']

function redact(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (REDACTABLE.some(r => k.toLowerCase().includes(r))) {
      out[k] = '[REDACTED]'
    } else if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      out[k] = redact(v as Record<string, unknown>)
    } else {
      out[k] = v
    }
  }
  return out
}

function fmt(level: string, message: string, meta?: Record<string, unknown>) {
  const ts = new Date().toISOString()
  const base: Record<string, unknown> = { ts, level, message }
  if (meta) Object.assign(base, redact(meta))
  if (process.env.NODE_ENV === 'production') {
    process.stdout.write(JSON.stringify(base) + '\n')
  } else {
    const extra = meta ? ' ' + JSON.stringify(redact(meta)) : ''
    process.stdout.write(`[${level.toUpperCase()}] ${ts} ${message}${extra}\n`)
  }
}

export const logger = {
  info: (message: string, meta?: Record<string, unknown>) => fmt('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => fmt('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => fmt('error', message, meta),
  debug: (message: string, meta?: Record<string, unknown>) => fmt('debug', message, meta),
}

export function correlationMiddleware(req: any, _res: any, next: any) {
  const id = randomBytes(8).toString('hex')
  req.correlationId = id
  next()
}
