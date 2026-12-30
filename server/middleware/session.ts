import type { Request, Response, NextFunction } from 'express'
import { tokenSignature, verifyToken } from '../lib/token.js'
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

function requestToken(req: Request) {
  const auth = req.headers.authorization
  return auth?.startsWith('Bearer ') ? auth.slice(7) : parseCookies(req.headers.cookie).token
}

/** Ends the login this request names. The account's other logins stay. */
export function endLogin(req: Request) {
  const token = requestToken(req)
  const payload = token && verifyToken(token)
  if (!payload) return
  const db = getDb()
  db.prepare('DELETE FROM ended_logins WHERE expires_at < unixepoch()').run()
  db.prepare('INSERT INTO ended_logins (signature, expires_at) VALUES (?, ?) ON CONFLICT DO NOTHING').run(tokenSignature(token), payload.exp)
}

export function sessionMiddleware(req: Request, _res: Response, next: NextFunction) {
  const token = requestToken(req)
  if (token) {
    const payload = verifyToken(token)
    if (payload) {
      const db = getDb()
      req.loginEnded = !!db.prepare('SELECT 1 FROM ended_logins WHERE signature = ?').get(tokenSignature(token))
      const user = !req.loginEnded && db.prepare('SELECT id, email, role, session_version FROM users WHERE id = ? AND disabled = 0').get(payload.id) as
        | (Pick<AuthUser, 'id' | 'email' | 'role'> & { session_version: number })
        | undefined | false
      if (user && user.session_version === (payload.v ?? 1)) {
        req.user = { ...user, permissions: permissionsFor(user) }
      } else if (!user) {
        // The user was deleted or disabled, or this login was logged out.
      } else {
        console.debug('sessionMiddleware: token version mismatch — session revoked')
      }
    } else {
      console.debug('sessionMiddleware: invalid or expired token presented')
    }
  }
  next()
}
