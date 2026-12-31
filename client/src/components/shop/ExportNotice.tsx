import { Link } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import type { ExportQuote } from '../../../../server/lib/destinations'
import { approximate, dutiesNote } from '../../lib/abroad'

/** What a shopper abroad must know before paying: duties, the approximate total and the policy. */
export function ExportNotice({ quote, total }: { quote: ExportQuote; total: number }) {
  const { i18n } = useLingui()
  return <div className="order-export">
    {quote.exchangeRate && <p>{i18n.t('Approximate total')}: <bdi dir="ltr">{approximate(total, quote.currency, quote.exchangeRate)}</bdi>. {i18n.t('We charge in Kuwaiti dinars, so your bank sets the final amount.')}</p>}
    <p>{dutiesNote(quote.duties, quote.country)}</p>
    <Link to="/international" target="_blank">{i18n.t('International shipping and returns')}</Link>
  </div>
}
