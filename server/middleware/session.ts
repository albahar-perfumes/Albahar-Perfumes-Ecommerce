import type { Request, Response, NextFunction } from 'express'
import { verifyToken } from '../lib/token.js'

function parseCookies(cookie: string | undefined): Record<string, string> {
  if (!cookie) return {}
  return Object.fromEntries(
    cookie.split(';').filter((c) => c.includes('=')).map((c) => {
      const i = c.indexOf('=')
      return [c.slice(0, i).trim(), c.slice(i + 1).trim()]
    })
  )
}

export function sessionMiddleware(req: Request, _res: Response, next: NextFunction) {
  const auth = req.headers.authorization
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : parseCookies(req.headers.cookie).token
  if (token) {
    const payload = verifyToken(token)
    if (payload) {
      req.user = { id: payload.id, email: payload.email, role: payload.role }
    } else {
      console.debug('sessionMiddleware: invalid or expired token presented')
    }
  }
  next()
}
