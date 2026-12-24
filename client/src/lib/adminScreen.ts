import { lazy as reactLazy, type ComponentType } from 'react'
import { ScreenUnavailable } from '../pages/admin/ScreenUnavailable'

/**
 * Loads an admin screen when staff open it. A deploy or a lost connection can make its files
 * unavailable. Only that screen shows the problem, so edits on another screen are safe.
 */
export function lazy(load: () => Promise<{ default: ComponentType }>) {
  return reactLazy(() => load().catch((error: unknown) => {
    console.error('Admin screen failed to load:', error)
    return { default: ScreenUnavailable }
  }))
}
