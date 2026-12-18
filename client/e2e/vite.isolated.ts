import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import lingui from '@lingui/vite-plugin'

// A request missed by a browser fixture must never reach the developer's API.
export default defineConfig({
  envDir: false,
  define: {
    'import.meta.env.VITE_API_BASE': JSON.stringify('/api'), 'import.meta.env.VITE_SENTRY_DSN': '""',
    'import.meta.env.VITE_GA4_ID': '"G-TEST"', 'import.meta.env.VITE_GOOGLE_ADS_ID': '"AW-123"',
    'import.meta.env.VITE_META_PIXEL_ID': '"123"', 'import.meta.env.VITE_CLARITY_ID': '"test"',
    'import.meta.env.VITE_TIKTOK_PIXEL_ID': '"TESTPIXEL"',
  },
  plugins: [react(), tailwindcss(), lingui(), {
    name: 'isolated-fixtures',
    configureServer(server) {
      server.middlewares.use('/api', (_req, res) => {
        res.statusCode = 404
        res.end(JSON.stringify({ ok: false, error: 'No test fixture for this request' }))
      })
    },
  }],
})
