import { useLayoutEffect, useRef, useState, type Ref, type RefObject } from 'react'
import { useLingui } from '@lingui/react'

interface FilmProps {
  source: string
  manualOnly: boolean
  stoppedRef: RefObject<boolean>
  playbackRef?: Ref<HTMLButtonElement>
  onPlayingChange?: (playing: boolean) => void
}

type Network = EventTarget & { saveData?: boolean }

export function HomeFilm({ source, manualOnly, stoppedRef, playbackRef, onPlayingChange }: FilmProps) {
  const { i18n } = useLingui()
  const movie = useRef<HTMLVideoElement>(null)
  const toggle = useRef<() => void>(null)
  const notify = useRef(onPlayingChange)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  // Keep the picture and a single Play button until a manual viewer asks for a film.
  const [start, setStart] = useState(() => {
    const network = (navigator as Navigator & { connection?: Network }).connection
    return manualOnly || window.matchMedia('(pointer: coarse), (prefers-reduced-motion: reduce)').matches || network?.saveData
      ? 'idle' : 'auto'
  })
  useLayoutEffect(() => { notify.current = onPlayingChange }, [onPlayingChange])

  useLayoutEffect(() => {
    if (start === 'idle') return
    const video = movie.current!
    const doc = video.ownerDocument
    const win = doc.defaultView!
    const hero = video.closest('section')!
    const photo = hero.querySelector('picture img') as HTMLImageElement
    const motion = win.matchMedia('(prefers-reduced-motion: reduce)')
    const touch = win.matchMedia('(pointer: coarse)')
    const network = (win.navigator as Navigator & { connection?: Network }).connection
    const controller = new AbortController()
    const options = { signal: controller.signal }
    let inView = false
    let painted = false
    let manual = start === 'manual'
    let broken = false
    let suspended = false
    let attempt = 0
    let frame = 0

    const report = (active: boolean) => {
      setPlaying(active)
      notify.current?.(active)
    }
    const allowed = () => {
      const modal = 'dialog[open], [aria-modal="true"]:not([hidden],[aria-hidden="true"])'
      if (suspended || doc.hidden || !inView || broken || stoppedRef.current || doc.querySelector(modal)) return false
      if (doc !== document && (document.hidden || document.querySelector(modal))) return false
      if (manual) return true
      return painted && doc.readyState === 'complete' && !manualOnly && !motion.matches && !touch.matches && !network?.saveData
    }
    const failure = () => {
      broken = true
      video.pause()
      report(false)
      setFailed(true)
    }
    function sync() {
      if (!allowed()) {
        attempt++
        if (!video.paused) video.pause()
        return
      }
      if (!video.paused || video.ended) return
      // A missing src is the transfer guard. Some browsers fetch even with preload="none".
      if (!video.hasAttribute('src')) video.src = source
      const token = ++attempt
      video.play().catch(error => {
        if (options.signal.aborted || token !== attempt || error.name === 'AbortError') return
        if (error.name === 'NotAllowedError') {
          stoppedRef.current = true
          report(false)
        } else failure()
      })
    }
    toggle.current = () => {
      stoppedRef.current = !video.paused && !video.ended
      manual = !stoppedRef.current
      if (video.ended) video.currentTime = 0
      sync()
    }
    video.muted = true
    video.addEventListener('playing', () => {
      if (allowed()) report(true)
      else video.pause()
    }, options)
    video.addEventListener('pause', () => { if (video.paused) report(false) }, options)
    video.addEventListener('ended', () => { stoppedRef.current = true; report(false) }, options)
    video.addEventListener('error', failure, options)
    const visibility = new win.IntersectionObserver(entries => {
      const last = entries.at(-1)
      inView = !!last?.isIntersecting && last.intersectionRatio >= .05
      sync()
    }, { threshold: [0, .05] })
    visibility.observe(hero)
    const modals = new MutationObserver(sync)
    for (const owner of new Set([doc, document])) {
      owner.addEventListener('visibilitychange', sync, options)
      modals.observe(owner.body, { childList: true, subtree: true, attributeFilter: ['open', 'aria-modal', 'aria-hidden', 'hidden'] })
    }
    win.addEventListener('load', sync, options)
    win.addEventListener('pagehide', () => { suspended = true; sync() }, options)
    win.addEventListener('pageshow', () => { suspended = false; sync() }, options)
    for (const preference of [touch, motion, network]) {
      preference?.addEventListener?.('change', () => { manual = false; sync() }, options)
    }
    if (manual) {
      // Start in the activation event, before the first intersection notification.
      const bounds = hero.getBoundingClientRect()
      inView = bounds.top < win.innerHeight && bounds.bottom > 0
      sync()
    } else {
      void photo.decode().catch(() => {}).then(() => {
        if (options.signal.aborted) return
        frame = win.requestAnimationFrame(() => {
          frame = win.requestAnimationFrame(() => { painted = true; sync() })
        })
      })
    }
    return () => {
      controller.abort()
      win.cancelAnimationFrame(frame)
      visibility.disconnect()
      modals.disconnect()
      toggle.current = null
      if (video.hasAttribute('src')) {
        video.pause()
        video.removeAttribute('src')
        video.load()
        notify.current?.(false)
      }
    }
  }, [manualOnly, source, start, stoppedRef])

  function activate() {
    if (start === 'idle') {
      stoppedRef.current = false
      setStart('manual')
    } else toggle.current?.()
  }

  return <>
    {start !== 'idle' && <video ref={movie} aria-hidden="true" className="home-film" data-playing={playing} muted playsInline
      preload="none" disablePictureInPicture />}
    {!failed && <button type="button" className="home-video-button" ref={playbackRef} onClick={activate}
      aria-label={playing ? i18n.t('Pause video') : i18n.t('Play video')}>
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        {playing ? <><rect x="4" y="2" width="5" height="20" rx="2" /><rect x="15" y="2" width="5" height="20" rx="2" /></>
          : <path d="M4 5Q4 1 8 3L20 10Q23 12 20 14L8 21Q4 23 4 19Z" />}
      </svg>
    </button>}
    {failed && <p className="home-film-error" role="status">{i18n.t('Video unavailable. Showing the photo.')}</p>}
  </>
}
