import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { useAdminFetch } from '../../../hooks/useAdminFetch'
import { HttpError } from '../../../lib/api/core'
import { getDocuments, pdfProblem, uploadDocument, type DocumentLibrary, type NewDocument } from '../../../lib/api/documents'

export type UploadTarget = number | 'new'
type UploadProblem = 'type' | 'size' | 'titles' | 'failed'

/** The document list with one change at a time. Every change returns the saved list. */
export function useDocuments() {
  const { i18n } = useLingui()
  const { data, loading, error, reload } = useAdminFetch(getDocuments)
  const [saved, setSaved] = useState<DocumentLibrary>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; failed?: boolean; stale?: boolean }>()
  const [upload, setUpload] = useState<{ target: UploadTarget; percent: number }>()
  const [rejected, setRejected] = useState<{ target: UploadTarget; problem: UploadProblem; name: string }>()
  const uploading = useRef<AbortController>(undefined)
  useEffect(() => () => uploading.current?.abort(), [])

  // A lost response does not mean the change failed, so show what the server has.
  async function readBack() {
    try {
      setSaved(await getDocuments())
      return true
    } catch { return false }
  }
  function warnStale() {
    setNotice({ failed: true, stale: true, text: i18n.t('This list may be out of date. Load it again before you make more changes.') })
  }
  async function refresh() {
    if (busy) return
    setBusy(true)
    if (await readBack()) setNotice({ text: i18n.t('The list is up to date.') })
    else warnStale()
    setBusy(false)
  }

  async function run(write: () => Promise<DocumentLibrary>, done: string) {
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
      if (!fresh && status !== 403) warnStale()
      else setNotice({ failed: true, text: status === 403 ? i18n.t('You cannot make this change. Ask the owner.')
        : status === 422 ? i18n.t('Enter a title in Arabic and English.')
        : status === 404 || status === 409 ? i18n.t('Someone else changed this. The page now shows the latest version. Try again.')
        : i18n.t('Could not confirm the change. Check the list before trying again.') })
      return false
    } finally { setBusy(false) }
  }

  /** Returns the document ID once the file is saved. */
  async function send(target: number | NewDocument, file: File, done: string) {
    if (busy) return
    const slot = typeof target === 'number' ? target : 'new'
    const controller = new AbortController()
    uploading.current = controller
    setBusy(true)
    setNotice(undefined)
    setRejected(undefined)
    try {
      const problem = await pdfProblem(file)
      controller.signal.throwIfAborted()
      if (problem) return void setRejected({ target: slot, problem, name: file.name })
      setUpload({ target: slot, percent: 0 })
      const { id, ...library } = await uploadDocument(target, file, percent => setUpload({ target: slot, percent }), controller.signal)
      setSaved(library)
      setNotice({ text: done })
      return id
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 0
      if (!await readBack()) warnStale()
      else if (controller.signal.aborted) setNotice({ text: i18n.t('Upload cancelled.') })
      if (!controller.signal.aborted) setRejected({ target: slot, name: file.name, problem: status === 413 ? 'size' : status === 415 ? 'type' : status === 422 ? 'titles' : 'failed' })
    } finally {
      setUpload(undefined)
      setBusy(false)
    }
  }

  return {
    library: saved ?? data, loading, error, reload, busy, notice, upload, rejected, run, send, refresh,
    say: setNotice, cancelUpload: () => uploading.current?.abort(), clearRejected: () => setRejected(undefined),
  }
}

export type Documents = ReturnType<typeof useDocuments>
