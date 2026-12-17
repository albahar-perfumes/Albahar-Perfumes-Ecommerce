import { fetchApi } from './core'
import type { Permission } from '../types'

export interface StaffMember {
  id: number
  name: string
  email: string
  phone: string | null
  permissions: Permission[]
  disabled: boolean
}

export function getStaff(signal: AbortSignal) {
  return fetchApi<StaffMember[]>('/admin/staff', undefined, signal)
}

export function createStaff(data: Omit<StaffMember, 'id' | 'disabled'> & { password: string }) {
  return fetchApi<{ id: number }>('/admin/staff', { method: 'POST', body: JSON.stringify(data) })
}

export type StaffChanges = Partial<Omit<StaffMember, 'id'>> & { password?: string }

export function updateStaff(id: number, changes: StaffChanges) {
  return fetchApi<null>(`/admin/staff/${id}`, { method: 'PATCH', body: JSON.stringify(changes) })
}
