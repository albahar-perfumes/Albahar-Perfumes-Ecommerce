import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import { HttpError } from '../../../lib/api/core'
import { coverLimit, uploadCover } from '../../../lib/api/library'
import { fileSize } from '../../../lib/fileSize'
import type { UploadTarget } from '../documents/useDocuments'

type CoverUpload = { percent?: number; problem?: string }

/** Cover uploads by book. They belong to the page, so they continue while staff look at the list or another book. */
export function useCovers(onUploaded: (target: UploadTarget, cover: string) => void) {
  const { i18n } = useLingui()
  const [uploads, setUploads] = useState<Partial<Record<UploadTarget, CoverUpload>>>({})
  // Titles of books whose chosen cover the server no longer has. A rejected replacement does not change that.
  const [lost, setLost] = useState<Partial<Record<UploadTarget, string>>>({})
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
      lose(target)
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

  /** Marks the cover of this book as missing. Without a title, clears the mark. */
  function lose(target: UploadTarget, title?: string) {
    setLost(current => ({ ...current, [target]: title }))
  }

  function forget(target: UploadTarget) {
    running.current.get(target)?.controller.abort()
    running.current.delete(target)
    show(target)
    lose(target)
  }

  return { uploads, lost, pick, finished, lose, forget }
}
