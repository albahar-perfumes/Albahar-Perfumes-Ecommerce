
import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import lingui from '@lingui/vite-plugin'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import type { ViteDevServer } from 'vite'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    lingui(),
    {
      name: 'inject-tracking',
      transformIndexHtml(html: string) {
        const ga4Id = process.env.VITE_GA4_ID
        const clarityId = process.env.VITE_CLARITY_ID
        const pixelId = process.env.VITE_META_PIXEL_ID
        const tags: string[] = []

        if (ga4Id) {
          tags.push(`<script async src="https://www.googletagmanager.com/gtag/js?id=${ga4Id}"></script>`)
          tags.push(`<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${ga4Id}')</script>`)
        }
        if (clarityId) {
          tags.push(`<script>(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y)})(window,document,"clarity","script","${clarityId}")</script>`)
        }
        if (pixelId) {
          tags.push(`<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${pixelId}');fbq('track','PageView')</script>`)
          tags.push(`<noscript><img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=${pixelId}&ev=PageView&noscript=1"/></noscript>`)
        }

        return tags.length > 0
          ? html.replace('</head>', `  ${tags.join('\n  ')}\n  </head>`)
          : html
      },
    },
    {
      name: 'startup-message',
      configureServer(server: ViteDevServer) {
        server.httpServer?.once('listening', () => {
          setTimeout(() => {
            console.info('Frontend ready. Backend must be running on http://localhost:3001 — if you see API errors, check the server terminal.')
          }, 100)
        })
      },
    },
    process.env.SENTRY_AUTH_TOKEN ? sentryVitePlugin({
      org: process.env.SENTRY_ORG || 'albaharperfumes',
      project: process.env.SENTRY_PROJECT || 'javascript',
      authToken: process.env.SENTRY_AUTH_TOKEN,
      telemetry: false,
    }) : null,
  ].filter(Boolean),
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        ws: true,
        configure: (proxy) => {
          proxy.on('error', (err: NodeJS.ErrnoException, _req, res) => {
            if ('writeHead' in res) {
              if (err.code === 'ECONNREFUSED') {
                console.error('API server (http://localhost:3001) is not running. Start it with: npm run dev --prefix server')
              }
              res.writeHead(502, { 'Content-Type': 'application/json' })
              res.end(JSON.stringify({ ok: false, error: 'API server unreachable' }))
            }
          })
        },
      },
      '/imgs': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        ws: true,
      },
      '/instagram': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/tests/setup.ts'],
  },
})
