import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { useAdminFetch } from '../../../hooks/useAdminFetch'
import { HttpError } from '../../../lib/api/core'
import { getDocuments, pdfProblem, uploadDocument } from '../../../lib/api/documents'

export type UploadTarget = number | 'new'
type UploadProblem = 'type' | 'incomplete' | 'size' | 'titles' | 'failed'
type Rejection = { problem: UploadProblem; name: string }
/** Returns true when the page itself shows this reason for a 422. */
export type Explain = (reason: string) => boolean
type Upload<List, New> = (target: number | New, file: File, onProgress: (percent: number) => void, signal: AbortSignal) => Promise<List & { id: number }>

/** The document list with one change at a time. Every change returns the saved list. */
export function useDocuments() {
  const { i18n } = useLingui()
  return usePdfList(getDocuments, uploadDocument, i18n.t('Enter a title in Arabic and English.'))
}

/** A list of PDFs that staff change one at a time. `missing` explains a 422 from the server,
 * unless the `explain` of that change shows the reason itself. */
export function usePdfList<List, New>(load: (signal?: AbortSignal) => Promise<List>, uploadFile: Upload<List, New>, missing: string) {
  const { i18n } = useLingui()
  const { data, loading, error, reload } = useAdminFetch(load)
  const [saved, setSaved] = useState<List>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; failed?: boolean; stale?: boolean }>()
  const [upload, setUpload] = useState<{ target: UploadTarget; percent: number }>()
  const [rejected, setRejected] = useState<Partial<Record<UploadTarget, Rejection>>>({})
  const uploading = useRef<AbortController>(undefined)
  useEffect(() => () => uploading.current?.abort(), [])

  function reject(target: UploadTarget, reason?: Rejection) {
    setRejected(current => ({ ...current, [target]: reason }))
  }
  // A lost response does not mean the change failed, so show what the server has.
  async function readBack() {
    try {
      setSaved(await load())
      return true
    } catch { return false }
  }
  function warnStale() {
    setNotice({ failed: true, stale: true, text: i18n.t('This list may be out of date. Reload it before editing.') })
  }
  async function refresh() {
    if (busy) return
    setBusy(true)
    if (await readBack()) setNotice({ text: i18n.t('The list is up to date.') })
    else warnStale()
    setBusy(false)
  }

  /** Blocks every other change while a form waits for a file that it saves next. */
  async function hold<T>(wait: Promise<T>) {
    setBusy(true)
    setNotice(undefined)
    try { return await wait } finally { setBusy(false) }
  }

  async function run(write: () => Promise<List>, done: string, explain?: Explain) {
    if (busy) return false
    setBusy(true)
    setNotice(undefined)
    try {
      setSaved(await write())
      setNotice({ text: done })
      return true
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 0
      const fresh = await readBack()
      const explained = status === 422 && explain?.((e as HttpError).message)
      if (!fresh && status !== 403) warnStale()
      else if (!explained) setNotice({ failed: true, text: status === 403 ? i18n.t('You cannot make this change. Ask the owner.')
        : status === 422 ? missing
        : status === 404 || status === 409 ? i18n.t('The list changed. Check the updated list and try again.')
        : i18n.t('Could not confirm the change. Check the list before trying again.') })
      return false
    } finally { setBusy(false) }
  }

  /** Returns the ID once the file is saved. */
  async function send(target: number | New, file: File, done: string, explain?: Explain) {
    if (busy) return
    const slot = typeof target === 'number' ? target : 'new'
    const controller = new AbortController()
    uploading.current = controller
    setBusy(true)
    setNotice(undefined)
    reject(slot)
    try {
      const problem = await pdfProblem(file)
      controller.signal.throwIfAborted()
      if (problem) return void reject(slot, { problem, name: file.name })
      setUpload({ target: slot, percent: 0 })
      const { id, ...list } = await uploadFile(target, file, percent => setUpload({ target: slot, percent }), controller.signal)
      setSaved(list as List)
      setNotice({ text: done })
      return id
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 0
      const fresh = await readBack()
      const { aborted } = controller.signal
      const explained = !aborted && status === 422 && explain?.((e as HttpError).message)
      if (!fresh) warnStale()
      else if (aborted) setNotice({ text: i18n.t('Upload cancelled.') })
      if (!aborted && !explained) reject(slot, { name: file.name, problem: status === 413 ? 'size' : status === 415 ? 'type' : status === 422 ? 'titles' : 'failed' })
    } finally {
      setUpload(undefined)
      setBusy(false)
    }
  }

  return {
    library: saved ?? data, loading, error, reload, busy, notice, upload, rejected, missing, hold, run, send, refresh,
    say: setNotice, cancelUpload: () => uploading.current?.abort(),
    /** Without a target, clears every rejection in the list. */
    clearRejected: (target?: UploadTarget) => target === undefined ? setRejected({}) : reject(target),
  }
}

export type Documents = ReturnType<typeof useDocuments>
/** The parts of a list that the shared upload and notice controls use. */
export type PdfList = Pick<Documents, 'upload' | 'rejected' | 'missing' | 'cancelUpload' | 'notice' | 'busy' | 'refresh'>
