import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { policyDescription, policyParts, policyTitles, publicPolicies, type PolicyPage as Policy, type PolicySlug } from '../../../server/lib/policies'
import { Seo } from '../components/Seo'
import { StoreIcon } from '../components/StoreIcon'
import { useLocale } from '../contexts/LocaleContext'
import { ALBAHAR_BRAND } from '../lib/config'
import { getPolicy } from '../lib/api/policies'
import { NotFoundPage } from './NotFoundPage'
import { CurrentPrivacy, TermsPage } from './TermsPage'
import './policy.css'

// Keep each page after its first visit, so Back returns to the same place in the text.
const visited = new Map<PolicySlug, Policy>()

export function PolicyPage({ slug }: { slug: PolicySlug }) {
  const { i18n } = useLingui()
  const { locale } = useLocale()
  const { pathname, search, hash } = useLocation()
  const [page, setPage] = useState(() => visited.get(slug))
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (failed) return
    const ac = new AbortController()
    getPolicy(slug, ac.signal).then(page => { visited.set(slug, page); setPage(page) })
      .catch(() => {
        if (ac.signal.aborted) return
        // The kept text may be out of date.
        visited.delete(slug); setPage(undefined); setFailed(true)
      })
    return () => ac.abort()
  }, [slug, failed])
  // The router looks for the linked section before the text arrives.
  const waited = useRef(!page)
  useEffect(() => {
    if (page && waited.current && hash) document.getElementById(hash.slice(1))?.scrollIntoView()
    if (page) waited.current = false
  }, [page, hash])

  // The router also accepts other spellings, such as /Returns/. The server redirects them too.
  if (pathname !== `/${slug}`) return <Navigate to={{ pathname: `/${slug}`, search, hash }} replace />
  const title = policyTitles[slug][locale], description = `${title} — ${ALBAHAR_BRAND}`
  if (!page) return <div className="min-h-[100dvh]" aria-busy={!failed}>
    {failed && <>
      <Seo title={title} description={description} />
      <p role="alert" className="px-4 py-24 text-center">{i18n.t('Failed to load data')}{' '}
        <button type="button" className="min-h-11 min-w-11 underline" onClick={() => setFailed(false)}>{i18n.t('Retry')}</button></p>
    </>}
  </div>
  const privacyLive = page.live?.includes('privacy')
  // Older links, such as those in the cookie notice, open the privacy text inside the first terms page.
  if (slug === 'terms' && hash === '#privacy' && (page.html || privacyLive)) return <Navigate to="/privacy" replace />
  if (!page.html && slug === 'terms') return <TermsPage privacyLive={privacyLive} />
  if (!page.html && slug !== 'privacy') return <NotFoundPage />
  const html = page.html?.[locale]
  return <>
    <Seo title={title} description={policyDescription(html ?? '') || description} />
    <PolicyContent slug={slug} html={html} live={page.live} publishedAt={page.publishedAt}><CurrentPrivacy /></PolicyContent>
  </>
}

const opensHere = (event: MouseEvent) => !(event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)

/** One policy with links to the others, in the language of the nearest labels. Without text of its own, it shows its children. */
export function PolicyContent({ slug, html, live, publishedAt, children }: {
  slug: PolicySlug; html?: string; live: PolicySlug[]; publishedAt: string | null; children?: ReactNode
}) {
  const { i18n } = useLingui()
  const locale = i18n.locale === 'ar' ? 'ar' : 'en'
  const navigate = useNavigate()
  const details = useRef<HTMLDetailsElement>(null)
  const parts = useMemo(() => policyParts(html ?? ''), [html])
  const markup = useMemo(() => ({ __html: parts.html }), [parts])
  const title = policyTitles[slug][locale]

  function open(id: string) {
    if (details.current) details.current.open = false
    const heading = document.getElementById(id)
    heading?.scrollIntoView()
    heading?.focus({ preventScroll: true })
  }
  // Links that staff wrote are plain HTML. Open store pages without loading the whole site again.
  function follow(event: MouseEvent) {
    const link = (event.target as Element).closest('a')
    if (!link?.getAttribute('href')?.startsWith('/') || event.defaultPrevented || !opensHere(event)) return
    event.preventDefault()
    void navigate(link.pathname + link.search + link.hash)
  }
  const links = <nav className="pp-links" aria-label={i18n.t('Store policies')}>
    {/* The preview also lists its own page before the first publication. */}
    {publicPolicies([...live, slug]).map(other =>
      <Link key={other} to={`/${other}`} aria-current={other === slug ? 'page' : undefined}>{policyTitles[other][locale]}</Link>)}
  </nav>
  const contents = parts.headings.length > 0 && <ol>{parts.headings.map(({ id, text }) =>
    <li key={id}><Link to={`#${id}`} replace onClick={event => { if (opensHere(event)) open(id) }}>{text}</Link></li>)}</ol>
  return <div className="pp-main">
    <nav className="pp-trail" aria-label={i18n.t('Breadcrumb')}>
      <Link to="/">{i18n.t('Home')}</Link><span aria-hidden="true">/</span><span aria-current="page">{title}</span>
    </nav>
    <div className="pp-beside">
      <aside>{links}{contents && <><h2>{i18n.t('On this page')}</h2>{contents}</>}</aside>
      <div>
        <h1>{title}</h1>
        {/* The terms and privacy texts state their own date. */}
        {publishedAt && (slug === 'shipping' || slug === 'returns') && <p className="pp-updated">{i18n.t('Last updated: {date}', {
          date: new Date(publishedAt).toLocaleDateString(locale === 'ar' ? 'ar-KW-u-nu-arab' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Kuwait' }),
        })}</p>}
        {contents && <details ref={details}><summary>{i18n.t('On this page')}<StoreIcon name="down" /></summary>{contents}</details>}
        {html ? <div className="policy-words" onClick={follow} dangerouslySetInnerHTML={markup} /> : <div className="policy-words">{children}</div>}
        <p className="pp-help">{i18n.t('Have a question about your order?')} <Link to="/contact">{i18n.t('Contact us')}</Link></p>
        <div className="pp-narrow"><h2>{i18n.t('Store policies')}</h2>{links}</div>
      </div>
    </div>
  </div>
}
