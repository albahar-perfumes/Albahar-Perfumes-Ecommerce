import { useLayoutEffect, useRef, useSyncExternalStore, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLingui } from '@lingui/react'
import { chooseConsent, getConsent, subscribeConsent } from '../lib/consent'

export function CookieConsent() {
  const { i18n } = useLingui()
  const consent = useSyncExternalStore(subscribeConsent, getConsent)
  const [editing, setEditing] = useState(false)
  const settings = useRef<HTMLButtonElement>(null)
  const bar = useRef<HTMLElement>(null)
  const open = !consent || editing

  useLayoutEffect(() => {
    const element = bar.current
    if (!element) return
    if (editing) element.focus({ preventScroll: true })
    // Only other fixed controls need the strip's measured height, including at large text sizes.
    const style = document.documentElement.style
    const measure = () => style.setProperty('--consent-height', `${element.offsetHeight}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
      style.removeProperty('--consent-height')
    }
  }, [open, editing])

  function choose(value: 'accepted' | 'rejected') {
    if (editing) settings.current?.focus({ preventScroll: true })
    setEditing(false)
    chooseConsent(value)
  }

  return <>
    <button ref={settings} type="button" className="min-h-11 hover:text-primary-text" onClick={() => {
      setEditing(true)
      bar.current?.focus({ preventScroll: true })
    }}>{i18n.t('Cookie settings')}</button>
    {open && <section ref={bar} tabIndex={-1} aria-label={i18n.t('Cookie settings')}
      className="cookie-strip fixed inset-x-0 bottom-0 z-40 mx-auto max-h-[42dvh] overflow-y-auto bg-ink text-bg text-sm rtl:text-[17px] leading-normal shadow-lg md:bottom-6 md:flex md:w-fit md:max-w-[min(48rem,calc(100%-16rem))] md:rounded-md">
      <p className="px-4 py-3 text-center text-balance md:text-start md:px-6 md:max-w-[33rem]">
        {i18n.t('May we use optional cookies for analytics and advertising?')}{' '}
        <Link className="inline-block text-primary-dim dark:text-primary-dim underline underline-offset-4 hover:text-inherit" to="/terms#privacy">{i18n.t('Privacy policy')}</Link>
      </p>
      <div className="grid grid-cols-2 border-t border-bg/30 md:border-t-0 md:border-s md:shrink-0 md:w-56">
        <button className="min-h-12 font-semibold hover:bg-bg/10 focus-visible:outline-offset-[-4px]" type="button" onClick={() => choose('accepted')}>{i18n.t('Accept')}</button>
        <button className="min-h-12 font-semibold hover:bg-bg/10 focus-visible:outline-offset-[-4px] border-s border-bg/30" type="button" onClick={() => choose('rejected')}>{i18n.t('Reject')}</button>
      </div>
    </section>}
  </>
}
