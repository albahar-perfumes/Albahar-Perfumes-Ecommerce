import { useId, useState } from 'react'
import { ReturnPolicy } from './ReturnPolicy'
import type { HomeFAQ } from '../../../server/lib/homepage'

export function FAQ({ content, locale }: { content: HomeFAQ; locale: 'ar' | 'en' }) {
  const [open, setOpen] = useState<number | null>(null)
  const id = useId()
  return <section className="home-more max-w-3xl mx-auto px-4 py-12 sm:py-20" aria-labelledby={id}>
    <h2 id={id} className="text-center">{content.title[locale]}</h2>
    <div className="space-y-2">
      {content.items.map(({ question, answer }, index) => {
        const expanded = open === index
        const label = `${id}-question-${index}`, panel = `${id}-answer-${index}`
        return <div key={label} className="border border-border">
          <button type="button" id={label} onClick={() => setOpen(expanded ? null : index)}
            className="w-full min-h-11 flex items-center justify-between gap-4 px-6 py-4 text-start font-medium"
            aria-expanded={expanded} aria-controls={panel}>
            {question[locale]}
            <svg aria-hidden="true" className={`size-5 shrink-0 ${expanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          <div hidden={!expanded} id={panel} role="region" aria-labelledby={label} className="px-6 pb-4 text-ink-muted whitespace-pre-line">
            {answer === 'returns' ? <ReturnPolicy /> : answer[locale]}
          </div>
        </div>
      })}
    </div>
  </section>
}
