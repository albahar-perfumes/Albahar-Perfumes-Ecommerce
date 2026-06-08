import type { Request, Response, NextFunction } from 'express'

export interface AuthUser {
  id: number
  email: string
  role: string
}

declare global {
  
  namespace Express {
    interface Request {
      user?: AuthUser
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

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ ok: false, error: 'Unauthorized' })
    return
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ ok: false, error: 'Forbidden' })
    return
  }
  next()
}
