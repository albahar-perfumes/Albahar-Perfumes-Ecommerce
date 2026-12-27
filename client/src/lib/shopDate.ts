/** The server saves UTC times without a zone. */
export const isoTime = (utc: string) => utc.replace(' ', 'T').replace(/Z?$/, 'Z')

// Western digits match the order numbers and prices beside these dates.
function format(utc: string, locale: string, options: Intl.DateTimeFormatOptions) {
  return new Date(isoTime(utc))
    .toLocaleString(locale === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB', { timeZone: 'Asia/Kuwait', day: 'numeric', ...options })
}

export function shopDate(utc: string, locale: string) {
  return format(utc, locale, { month: 'long', year: 'numeric' })
}

export function shopTime(utc: string, locale: string) {
  return format(utc, locale, { month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
}
