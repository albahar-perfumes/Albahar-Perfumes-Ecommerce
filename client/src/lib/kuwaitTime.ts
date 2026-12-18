export function kuwaitInput(utc: string | null) {
  return utc ? new Date(Date.parse(utc) + 3 * 3600000).toISOString().slice(0, 16) : ''
}

export function utcTime(local: string) {
  return local ? new Date(`${local}+03:00`).toISOString() : null
}

export function kuwaitTime(utc: string, locale: string) {
  return new Date(utc).toLocaleString(locale === 'ar' ? 'ar-KW' : 'en-GB', {
    timeZone: 'Asia/Kuwait', dateStyle: 'medium', timeStyle: 'short',
  })
}
