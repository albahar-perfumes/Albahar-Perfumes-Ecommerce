import { useLingui } from '@lingui/react'
import { useLocale } from '../../contexts/LocaleContext'
import { fileSize } from '../../lib/fileSize'
import type { Product } from '../../lib/types'
import { ShopIcon } from './ShopIcon'

export function ProductDocuments({ documents = [] }: Pick<Product, 'documents'>) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  if (!documents.length) return null
  return <section className="g1-documents">
    <h2>{i18n.t('Product documents')}</h2>
    <ul>{documents.map(({ id, size, ...titles }) => {
      const title = titles[`title_${locale}`]
      const url = `/documents/${id}?lang=${locale}`
      return <li key={id}>
        <div><strong>{title}</strong><small><bdi>PDF</bdi> · {fileSize(i18n, size)}</small></div>
        <div className="g1-document-links">
          <a className="g1-text-link" href={url} target="_blank" rel="noopener">
            <ShopIcon name="open" />{i18n.t('Open')} <span className="sr-only">{title} {i18n.t('(opens in a new tab)')}</span>
          </a>
          <a className="g1-text-link" href={`${url}&download`} download>
            <ShopIcon name="download" />{i18n.t('Download')} <span className="sr-only">{title}</span>
          </a>
        </div>
      </li>
    })}</ul>
  </section>
}
