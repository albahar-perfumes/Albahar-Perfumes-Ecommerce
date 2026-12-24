import { useRef } from 'react'
import { useLingui } from '@lingui/react'
import { Button } from '../../components/Button'
import { isInstalledApp, useInstallPrompt } from '../../lib/adminApp'

const { userAgent, platform, maxTouchPoints } = navigator
// iPadOS identifies itself as a Mac.
const apple = /iPhone|iPad|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)
const android = /Android/.test(userAgent)

export function InstallApp() {
  const { i18n } = useLingui()
  const install = useInstallPrompt()
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  if (isInstalledApp()) return null

  const guides = [
    { show: !android, title: i18n.t('iPhone or iPad'), steps: [
      i18n.t('Open the admin in Safari.'),
      i18n.t('Tap Share. If you do not see it, tap the three dots next to the address first.'),
      i18n.t('Scroll down and tap Add to Home Screen.'),
      i18n.t('If you see Open as Web App, turn it on. Then tap Add.'),
      i18n.t('Open Al Bahar from the Home Screen and log in.'),
    ] },
    { show: !apple, title: i18n.t('Android'), steps: [
      i18n.t('Open the admin in Chrome.'),
      i18n.t('Tap the three dots, then tap Add to Home screen or Install app.'),
      i18n.t('Follow the steps on the screen, then open Al Bahar from the home screen.'),
    ] },
  ].filter(guide => guide.show)

  function open() {
    if (android && install) { install(); return }
    dialog.current?.showModal()
    // Close takes focus by default and would scroll enlarged text to the last step.
    title.current?.focus()
    dialog.current?.scrollTo(0, 0)
  }

  return <>
    <button type="button" onClick={open}
      className="flex min-h-11 items-center px-3 py-2 rounded-lg text-sm text-start cursor-pointer hover:bg-surface">
      {i18n.t('Install app')}
    </button>
    <dialog ref={dialog} aria-labelledby="install-title" onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}
      className="m-auto w-[min(28rem,calc(100%-2rem))] max-h-[90dvh] overflow-y-auto rounded-lg bg-surface-raised text-ink backdrop:bg-black/50">
      <div className="p-6">
        <h2 ref={title} id="install-title" tabIndex={-1} className="text-xl font-semibold mb-4 outline-none">{i18n.t('Install the admin on your phone')}</h2>
        {guides.map(({ title, steps }) => <section key={title} className="mb-5">
          <h3 className="font-semibold mb-2">{title}</h3>
          <ol className="list-decimal ps-6 space-y-2">{steps.map(step => <li key={step}>{step}</li>)}</ol>
        </section>)}
        <Button type="button" className="w-full" onClick={() => dialog.current?.close()}>{i18n.t('Close')}</Button>
      </div>
    </dialog>
  </>
}
