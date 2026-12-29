import type { ReactNode } from 'react'

export function EmptyState({ icon, title }: { icon: ReactNode; title: string }) {
  return (
    <div className="text-center py-12 px-4 animate-fade-in">
      <div className="text-5xl mb-4 text-ink-dim/30">{icon}</div>
      <h3 className="text-lg font-semibold mb-2">{title}</h3>
    </div>
  )
}
