import type { I18n } from '@lingui/core'

const megabyte = 1024 * 1024

export function fileSize(i18n: I18n, bytes: number) {
  if (bytes < megabyte) return i18n.t('{size} KB', { size: Math.max(1, Math.round(bytes / 1024)) })
  return i18n.t('{size} MB', { size: Math.round(bytes / megabyte * 10) / 10 })
}
