import { createContext, useContext, useState, type ReactNode } from 'react'
import type { Review } from '../lib/types'

type Draft = { rating: number; comment: string }
type Submission =
  | { status: 'pending'; draft: Draft }
  | { status: 'failed'; draft: Draft; error: string }
  | { status: 'saved'; review: Review }
  | { status: 'duplicate' }

function useSubmissionState() {
  const [submissions, setSubmissions] = useState<ReadonlyMap<string, Submission>>(() => new Map())

  function update(key: string, submission?: Submission) {
    setSubmissions(current => {
      const next = new Map(current)
      if (submission) next.set(key, submission)
      else next.delete(key)
      return next
    })
  }

  return { submissions, update }
}

const ReviewSubmissions = createContext<ReturnType<typeof useSubmissionState> | null>(null)

export function ReviewSubmissionsProvider({ children }: { children: ReactNode }) {
  const state = useSubmissionState()
  return <ReviewSubmissions.Provider value={state}>{children}</ReviewSubmissions.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useReviewSubmission(productId?: number, userId?: number) {
  const context = useContext(ReviewSubmissions)
  if (!context) throw new Error('useReviewSubmission requires ReviewSubmissionsProvider')
  const key = `${productId}:${userId}`
  return {
    submission: context.submissions.get(key),
    setSubmission: (value?: Submission) => context.update(key, value),
  }
}
