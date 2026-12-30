import { useEffect, useState } from 'react'
import type { Country, ExportQuote } from '../../../server/lib/destinations'
import { countryAbroad } from '../lib/abroad'
import { HttpError } from '../lib/api/core'
import { getDestinations, quoteShipping, type OpenDestination } from '../lib/api/shipping'
import { useLocalStorage } from './useLocalStorage'

/** The countries to offer. Undefined until the server answers. Empty while the shop only delivers in Kuwait, so the page shows no country choice. */
export function useDestinations() {
  const [destinations, setDestinations] = useState<OpenDestination[]>()
  useEffect(() => {
    const ac = new AbortController()
    getDestinations(ac.signal).then(data => { if (!ac.signal.aborted) setDestinations(data) }, () => {})
    return () => ac.abort()
  }, [])
  return destinations
}

/**
 * The country chosen in the cart, which checkout uses to suggest an address. Undefined means Kuwait, where every shopper starts.
 * A country that has closed since stays chosen until the shopper picks another. The quote says that it is closed.
 */
export function useShippingCountry() {
  const [saved, save] = useLocalStorage<Country | 'KW'>('ship-to', 'KW', true, { writeInitial: false })
  return { shipTo: countryAbroad({ country: saved }), setCountry: (country?: Country) => save(country ?? 'KW') }
}

/** The delivery price abroad for these lines. The quote is missing while it loads, after a failure and when the country is closed. */
export function useShippingQuote(country: Country | undefined, lines: string) {
  const key = `${country}:${lines}`
  const [answer, setAnswer] = useState<{ key: string; quote?: ExportQuote; closed?: boolean } | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!country || lines === '[]') return
    const ac = new AbortController()
    quoteShipping(country, JSON.parse(lines), ac.signal).then(
      quote => { if (!ac.signal.aborted) setAnswer({ key, quote }) },
      error => { if (!ac.signal.aborted) setAnswer({ key, closed: error instanceof HttpError && error.message === 'DESTINATION_CLOSED' }) })
    // Prices can change, so a country chosen again waits for a new quote.
    return () => { ac.abort(); setAnswer(null) }
  }, [country, lines, key, attempt])
  const current = answer?.key === key ? answer : null
  return { quote: current?.quote, closed: !!current?.closed, failed: !!current && !current.quote && !current.closed,
    retry: () => setAttempt(n => n + 1) }
}
