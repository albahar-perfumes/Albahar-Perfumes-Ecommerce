import { useEffect, useState } from 'react'
import { getInstagramFeed } from '../lib/api'
import type { InstagramPost } from '../lib/types'
import { useLingui } from '@lingui/react'
import { i18n } from '@lingui/core'

import { useSettings } from '../contexts/SettingsContext'

export function InstagramFeed() {
  const { settings } = useSettings()
  useLingui()
  const [posts, setPosts] = useState<InstagramPost[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const ac = new AbortController()
    let mounted = true
    getInstagramFeed(ac.signal)
      .then((data) => {
        if (!mounted) return
        setPosts(Array.isArray(data) ? data : [])
      })
      .catch((e) => {
        if (e?.name === 'AbortError') return
        console.error('Instagram feed fetch failed', e)
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => { ac.abort(); mounted = false }
  }, [])

  if (loading) return (
    <section className="py-12 sm:py-20 px-4 max-w-7xl mx-auto">
      <div className="flex items-center justify-center gap-2 mb-8">
        <InstagramIcon className="text-ink-dim" />
        <h2 className="text-2xl font-semibold font-display text-center">
          <span className="hover:text-primary transition-colors">{i18n.t('Follow Us on Instagram')}</span>
        </h2>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="aspect-square bg-surface rounded-lg animate-pulse" />
        ))}
      </div>
    </section>
  )

  return (
    <section className="py-12 sm:py-20 px-4 max-w-7xl mx-auto">
      <div className="flex items-center justify-center gap-2 mb-8">
        <InstagramIcon className="text-ink-dim" />
        <h2 className="text-2xl font-semibold font-display text-center">
          <a
            href={settings?.instagram}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center hover:text-primary transition-colors"
          >
            {i18n.t('Follow Us on Instagram')}
          </a>
        </h2>
      </div>

      {posts.length === 0 ? (
        <div className="flex flex-col items-center gap-4 py-12 text-ink-dim">
          <InstagramIcon className="text-ink-dim" />
          <p className="text-lg">
            <a
              href={settings?.instagram}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center hover:text-primary transition-colors"
            >
              {i18n.t('Follow Us on Instagram')}
            </a>
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            {posts.map((post, index) => (
              <a
                key={post.id}
                href={post.permalink}
                target="_blank"
                rel="noopener noreferrer"
                className="group relative aspect-square overflow-hidden bg-surface rounded-lg"
                aria-label={[i18n.t('View on Instagram'), post.caption?.trim(), (index + 1).toLocaleString(i18n.locale)].filter(Boolean).join(': ')}
              >
                {post.thumbnail_url ? (
                  <img
                    src={post.thumbnail_url}
                    alt=""
                    width="320"
                    height="320"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    loading="lazy"
                    onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/30 via-surface to-accent/30 rounded-lg">
                    <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="opacity-80">
                      <rect x="2" y="2" width="20" height="20" rx="5" ry="5"/>
                      <circle cx="12" cy="12" r="5"/>
                      <circle cx="17.5" cy="6.5" r="0.5" fill="white"/>
                    </svg>
                  </div>
                )}
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/60 group-focus-within:bg-black/60 transition-colors flex items-end p-3">
                  {post.caption && (
                    <p className="text-white text-xs opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity text-center w-full line-clamp-2" title={post.caption}>
                      {post.caption}
                    </p>
                  )}
                </div>
                <span className="absolute top-2 ltr:right-2 rtl:left-2 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                  <InstagramIcon size={20} />
                </span>
              </a>
            ))}
          </div>
          <div className="text-center mt-6">
            <a
              href={settings?.instagram}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center text-primary hover:underline text-sm"
            >
              {i18n.t('View all on Instagram')}
            </a>
          </div>
        </>
      )}
    </section>
  )
}

function InstagramIcon({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="2" y="2" width="20" height="20" rx="5" ry="5"/>
      <circle cx="12" cy="12" r="5"/>
      <circle cx="17.5" cy="6.5" r="0.5" fill="currentColor"/>
    </svg>
  )
}
