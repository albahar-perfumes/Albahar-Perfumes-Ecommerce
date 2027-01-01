
import { defineConfig } from 'vite'
import type { IncomingMessage } from 'node:http'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import lingui from '@lingui/vite-plugin'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import type { Plugin, ViteDevServer } from 'vite'

// A tab opened before order searches moved to a header still puts a name, email or phone in the address, and Vite prints addresses.
const legacyOrderSearch: Plugin = {
  name: 'legacy-order-search',
  configureServer: server => { server.middlewares.use(moveOrderSearch) },
  configurePreviewServer: server => { server.middlewares.use(moveOrderSearch) },
}
function moveOrderSearch(req: IncomingMessage, _res: unknown, next: () => void) {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (/^\/api\/admin\/orders\/?$/i.test(url.pathname) && url.searchParams.has('q')) {
    // The server ignores a repeated q and prefers a search header.
    const q = url.searchParams.getAll('q')
    if (q.length === 1 && !req.headers['x-order-search']) req.headers['x-order-search'] = encodeURIComponent(q[0])
    url.searchParams.delete('q')
    req.url = url.pathname + url.search
  }
  next()
}

// The app asks for its texts only once it runs. This script asks for them together with the app.
const textPreloads: Plugin = {
  name: 'text-preloads',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      const file = (catalogue: string) => {
        const chunk = Object.values(bundle!).find(file => file.type === 'chunk' && file.facadeModuleId?.endsWith(`/src/i18n/${catalogue}/messages.ts`))
        if (!chunk) throw new Error(`The build has no file for the texts in ${catalogue}`)
        return '/' + chunk.fileName
      }
      const files = { ar: [file('ar')], en: [file('en')], admin: ['ar', 'en', 'admin/ar', 'admin/en'].map(file) }
      // It comes before the stylesheets, because a script after them waits until they arrive.
      return html.replace('<script type="module"', app => String.raw`<script>
      (${JSON.stringify(files)})[/^\/admin(\/|$)/i.test(location.pathname) ? 'admin' : document.documentElement.lang].forEach(function(file) {
        var link = document.createElement('link')
        link.rel = 'modulepreload'
        link.crossOrigin = ''
        link.href = file
        document.head.appendChild(link)
      })
    </script>
    ${app}`)
    },
  },
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    lingui(),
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
    legacyOrderSearch,
    textPreloads,
    process.env.SENTRY_AUTH_TOKEN ? sentryVitePlugin({
      org: process.env.SENTRY_ORG || 'albaharperfumes',
      project: process.env.SENTRY_PROJECT || 'javascript',
      authToken: process.env.SENTRY_AUTH_TOKEN,
      telemetry: false,
    }) : null,
  ].filter(Boolean),
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Every page loads all of this at the start, so two files save a request for each part that the staff screens share.
          // The libraries rarely change, so a deploy leaves them in the shopper's cache.
          groups: [
            { name: 'libraries', tags: ['$initial'], test: /node_modules/, priority: 1 },
            { name: 'app', tags: ['$initial'] },
          ],
        },
      },
    },
  },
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
      '/documents': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/instagram': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        ws: true,
      },
    },
  },
})
