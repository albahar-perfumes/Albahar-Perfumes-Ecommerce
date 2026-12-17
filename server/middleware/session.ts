import type { Request, Response, NextFunction } from 'express'
import { verifyToken } from '../lib/token.js'
import { getDb } from '../db/index.js'
import { permissionsFor, type AuthUser } from './auth.js'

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
      const db = getDb()
      const user = db.prepare('SELECT id, email, role, session_version FROM users WHERE id = ?').get(payload.id) as
        | (Pick<AuthUser, 'id' | 'email' | 'role'> & { session_version: number })
        | undefined
      if (user && user.session_version === (payload.v ?? 1)) {
        req.user = { id: user.id, email: user.email, role: user.role, permissions: permissionsFor(user) }
      } else if (!user) {
        // user deleted
      } else {
        console.debug('sessionMiddleware: token version mismatch — session revoked')
      }
    } else {
      console.debug('sessionMiddleware: invalid or expired token presented')
    }
  }
  next()
}
