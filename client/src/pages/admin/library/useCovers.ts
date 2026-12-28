import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { HttpError } from '../../../lib/api/core'
import { coverLimit, uploadCover } from '../../../lib/api/library'
import { fileSize } from '../../../lib/fileSize'
import type { UploadTarget } from '../documents/useDocuments'

type CoverUpload = { percent?: number; problem?: string; lost?: boolean }

/** Cover uploads by book. They belong to the page, so they continue while staff look at the list or another book. */
export function useCovers(onUploaded: (target: UploadTarget, cover: string) => void) {
  const { i18n } = useLingui()
  const [uploads, setUploads] = useState<Partial<Record<UploadTarget, CoverUpload>>>({})
  const running = useRef(new Map<UploadTarget, { controller: AbortController; cover: Promise<string | undefined> }>())
  useEffect(() => {
    const all = running.current
    return () => all.forEach(({ controller }) => controller.abort())
  }, [])

  function show(target: UploadTarget, upload?: CoverUpload) {
    setUploads(current => ({ ...current, [target]: upload }))
  }

  /** Uploads a photo as soon as staff pick it. The book uses it once staff save. A book has one upload at a time. */
  function pick(target: UploadTarget, file: File) {
    if (running.current.has(target)) return
    const tooLarge = i18n.t('Choose a cover image no larger than {limit}.', { limit: fileSize(i18n, coverLimit) })
    if (file.size > coverLimit) return show(target, { problem: tooLarge })
    const controller = new AbortController()
    show(target, { percent: 0 })
    const cover = uploadCover(file, percent => show(target, { percent }), controller.signal).then(name => {
      if (controller.signal.aborted) return
      running.current.delete(target)
      show(target)
      onUploaded(target, name)
      return name
    }, (e: unknown) => {
      if (controller.signal.aborted) return undefined
      running.current.delete(target)
      const status = e instanceof HttpError ? e.status : 0
      show(target, { problem: status === 415 ? i18n.t('Choose a still JPG, PNG or WebP image up to 32 megapixels.')
        : status === 413 ? tooLarge
        : i18n.t('Could not upload the cover. Check your connection and try again.') })
    })
    running.current.set(target, { controller, cover })
  }

  /** Waits for a running upload. Gives the new cover, null when none was running, or undefined when it failed or staff cancelled it. */
  async function finished(target: UploadTarget) {
    const upload = running.current.get(target)
    return upload ? upload.cover : null
  }

  /** The server no longer has the cover of this book. The picker says so until staff choose or remove one. */
  function lost(target: UploadTarget) {
    show(target, { lost: true, problem: i18n.t('The cover image is no longer available. Select "Replace cover" to choose the image again or "Remove cover" to continue without a cover.') })
  }

  function forget(target: UploadTarget) {
    running.current.get(target)?.controller.abort()
    running.current.delete(target)
    show(target)
  }

  return { uploads, pick, finished, lost, forget }
}
