import './env.js'
import * as Sentry from '@sentry/node'

const searchHeader = /^(?:http\.request\.header\.)?x[-_](?:order|customer)[-_]search$/i
const plain = (value: object) => [Object.prototype, null].includes(Object.getPrototypeOf(value))

/** Staff search for customers by name, email or phone. Older tabs send the text in the address as q. */
function scrub(value: unknown, key = ''): unknown {
  // Sentry keeps its own objects here and never sends them.
  if (key === 'sdkProcessingMetadata') return value
  if (key === 'q' || searchHeader.test(key)) return '[Filtered]'
  if (typeof value === 'string') return value.replace(/((?:^|[?&])q=)[^&#\s]*/g, '$1[Filtered]')
  if (Array.isArray(value)) return value[0] === 'q' && value.length === 2 ? ['q', '[Filtered]'] : value.map(item => scrub(item))
  if (value && typeof value === 'object' && plain(value)) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, scrub(item, name)]))
  return value
}

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,
    beforeSend: event => scrub(event) as typeof event,
    beforeSendTransaction: event => scrub(event) as typeof event,
  })
}
