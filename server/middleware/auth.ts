import type { Request, Response, NextFunction, RequestHandler, Router } from 'express'
import { getDb } from '../db/index.js'
import { PERMISSIONS, type AccountRole, type Permission } from '../lib/permissions.js'

export interface AuthUser {
  id: number
  email: string
  role: AccountRole
  session_version: number
  permissions: readonly Permission[]
}

export function permissionsFor(user: Pick<AuthUser, 'id' | 'role'>): readonly Permission[] {
  if (user.role === 'owner') return PERMISSIONS
  if (user.role !== 'staff') return []
  const grants = getDb().prepare('SELECT permission FROM staff_permissions WHERE user_id = ?').pluck().all(user.id)
  return PERMISSIONS.filter(permission => grants.includes(permission))
}

/** Reads the account again, for requests that wait on an upload after their first check. Null means the session ended. */
export function currentPermissions({ id, session_version }: AuthUser) {
  const user = getDb().prepare('SELECT id, role FROM users WHERE id = ? AND session_version = ? AND disabled = 0').get(id, session_version) as
    Pick<AuthUser, 'id' | 'role'> | undefined
  return user ? permissionsFor(user) : null
}

declare global {
  
  namespace Express {
    interface Request {
      user?: AuthUser
      /** The request still carries a login that was logged out. */
      loginEnded?: boolean
    }
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ ok: false, error: 'Unauthorized' })
    return
  }
  next()
}

const permissionChecks = new WeakSet<RequestHandler>()

// Check the first handler for each method, before uploads or other work can run.
export function checkedAdminRouter(router: Router) {
  for (const { route, handle } of router.stack) {
    if (!route) {
      if (handle.length === 4) continue // Express error handler
      throw new Error('Admin middleware must be attached to a route after its permission check')
    }
    const checked = new Set<string>()
    for (const handler of route.stack) {
      if (checked.has(handler.method)) continue
      if (!permissionChecks.has(handler.handle)) {
        throw new Error(`Missing permission for ${handler.method} ${route.path}`)
      }
      checked.add(handler.method)
    }
  }
  return router
}

export function requirePermission(permission: Permission | ((req: Request) => Permission), ...alternatives: Permission[]): RequestHandler {
  const check: RequestHandler = (req, res, next) => {
    if (!req.user) {
      res.status(401).json({ ok: false, error: 'Unauthorized' })
      return
    }
    const required = typeof permission === 'function' ? permission(req) : permission
    const { permissions } = req.user
    if (!permissions.includes(required) && !alternatives.some(other => permissions.includes(other))) {
      res.status(403).json({ ok: false, error: 'Forbidden' })
      return
    }
    next()
  }
  permissionChecks.add(check)
  return check
}
