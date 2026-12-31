import { defineConfig } from '@playwright/test'
const port = Number(process.env.ISOLATED_PORT ?? 5467)
export default defineConfig({
  testDir: '.', testMatch: /(?:accessibility|admin-app|purchase-paths|initial-locale|staff|tracking|g1-shop|g1-home|shell|homepage-editor|campaign-pages|order-queue|library|international|calculator)\.spec\.ts$/,
  use: { baseURL: `http://127.0.0.1:${port}`, actionTimeout: 10000 },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: { command: `npx vite --config e2e/vite.isolated.ts --host 127.0.0.1 --port ${port} --strictPort`, cwd: '..', port },
})
