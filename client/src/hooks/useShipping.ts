import { useEffect, useState } from 'react'
import type { Country, ExportQuote } from '../../../server/lib/destinations'
import { getDestinations, quoteShipping, type OpenDestination } from '../lib/api/shipping'
import { useLocalStorage } from './useLocalStorage'

/** Empty while loading and while the shop only delivers in Kuwait, so the page shows no country choice. */
export function useDestinations() {
  const [destinations, setDestinations] = useState<OpenDestination[]>([])
  useEffect(() => {
    const ac = new AbortController()
    getDestinations(ac.signal).then(data => { if (!ac.signal.aborted) setDestinations(data) }, () => {})
    return () => ac.abort()
  }, [])
  return destinations
}

/** The country chosen in the cart, which checkout uses for a new address. */
export function useShippingCountry(destinations: OpenDestination[]) {
  const [saved, save] = useLocalStorage<Country | null>('ship-to', null, true, { writeInitial: false })
  return [destinations.find(d => d.country === saved), save] as const
}

/** The delivery price abroad for these lines. The quote is missing while it loads and after a failure. */
export function useShippingQuote(country: Country | undefined, lines: string) {
  const key = `${country}:${lines}`
  const [answer, setAnswer] = useState<{ key: string; quote?: ExportQuote } | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!country || lines === '[]') return
    const ac = new AbortController()
    quoteShipping(country, JSON.parse(lines), ac.signal).then(
      quote => { if (!ac.signal.aborted) setAnswer({ key, quote }) },
      () => { if (!ac.signal.aborted) setAnswer({ key }) })
    return () => ac.abort()
  }, [country, lines, key, attempt])
  const current = answer?.key === key ? answer : null
  return { quote: current?.quote, failed: !!current && !current.quote, retry: () => { setAnswer(null); setAttempt(n => n + 1) } }
}
