import { blockTracking, canTrack, getConsent, readChoice, subscribeConsent } from './consent'
import { startTikTok } from './tiktok'
import { startVitals } from './vitals'

const ga = import.meta.env.VITE_GA4_ID
const ads = import.meta.env.VITE_GOOGLE_ADS_ID
const meta = import.meta.env.VITE_META_PIXEL_ID
const clarity = import.meta.env.VITE_CLARITY_ID
type Command = (...args: unknown[]) => void
type Pixel = Command & { callMethod?: Command; queue: unknown[][] }

declare global {
  interface Window {
    dataLayer?: IArguments[]
    gtag?: Command
    fbq?: Command
    _fbq?: Command
    clarity?: Command
  }
}

let loaded = false
function loadScript(src: string) {
  const tag = document.createElement('script')
  tag.async = true
  tag.src = src
  document.head.append(tag)
  loaded = true
}

// Google consumes the original arguments objects as its SDK loads.
const gtag: Command = function () {
  window.dataLayer ??= []
  // eslint-disable-next-line prefer-rest-params -- gtag.js distinguishes Arguments from arrays.
  window.dataLayer.push(arguments)
}

function googleConsent(value: 'granted' | 'denied') {
  return { analytics_storage: value, ad_storage: value, ad_user_data: value, ad_personalization: value }
}

function startGoogle() {
  if (!ga && !ads) return
  window.gtag = gtag
  window.gtag('consent', 'update', googleConsent('granted'))
  window.gtag('js', new Date())
  if (ga) window.gtag('config', ga)
  if (ads) window.gtag('config', ads)
  if (ga) startVitals(ga)
  loadScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga || ads)}`)
}

function startMeta() {
  if (!meta) return
  const pixel: Pixel = Object.assign((...args: unknown[]) => {
    if (pixel.callMethod) pixel.callMethod(...args)
    else pixel.queue.push(args)
  }, { queue: [] as unknown[][], loaded: true, version: '2.0' })
  window.fbq ??= Object.assign(pixel, { push: pixel })
  window._fbq = window.fbq
  window.fbq('consent', 'grant')
  window.fbq('init', meta)
  window.fbq('track', 'PageView')
  loadScript('https://connect.facebook.net/en_US/fbevents.js')
}

function startClarity() {
  if (!clarity) return
  const q: unknown[][] = []
  window.clarity = Object.assign((...args: unknown[]) => q.push(args), { q })
  window.clarity('consentv2', { ad_Storage: 'granted', analytics_Storage: 'granted' })
  loadScript(`https://www.clarity.ms/tag/${encodeURIComponent(clarity)}`)
}

function withdraw() {
  // Block even unload beacons without resetting an in-progress checkout.
  const policy = document.createElement('meta')
  policy.httpEquiv = 'Content-Security-Policy'
  policy.content = "connect-src 'self' https://*.ingest.de.sentry.io; img-src 'self' data:; script-src 'self'; frame-src 'self'"
  document.head.append(policy)
  for (const revoke of [
    () => window.gtag?.('consent', 'update', googleConsent('denied')),
    () => window.fbq?.('consent', 'revoke'),
    () => window.ttq?.revokeConsent(),
    () => window.clarity?.('consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' }),
  ]) {
    try { revoke() } catch { /* A blocked tracker must not interrupt withdrawal. */ }
  }
}

export function initializeTracking() {
  gtag('consent', 'default', googleConsent('denied'))
  function sync() {
    if (getConsent() === 'accepted') {
      // A document policy cannot be relaxed. Only a new grant needs a fresh page.
      if (!canTrack()) {
        if (readChoice() === 'accepted') window.location.reload()
        return
      }
      for (const start of [startGoogle, startMeta, startClarity, () => startTikTok(loadScript)]) {
        try { start() } catch { /* A blocked SDK must not prevent shopping. */ }
      }
    } else if (loaded) {
      loaded = false
      blockTracking()
      withdraw()
    }
  }
  subscribeConsent(sync)
  sync()
}
