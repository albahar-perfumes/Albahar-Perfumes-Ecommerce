
import { createLogger, defineConfig } from 'vite'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import lingui from '@lingui/vite-plugin'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import type { ViteDevServer } from 'vite'

// A failed request prints its address, and a tab opened before order searches moved to a header still puts a customer's name, email or phone there.
const logger = createLogger()
const logError = logger.error
logger.error = (message, options) => logError(message.replace(/([?&]q=)[^&\s\p{Cc}]*/gu, '$1REDACTED'), options)

export default defineConfig({
  customLogger: logger,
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
