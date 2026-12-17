import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: '.', testMatch: /(?:purchase-paths|initial-locale)\.spec\.ts$/,
  use: { baseURL: 'http://127.0.0.1:5467', actionTimeout: 10000 },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: { command: 'npx vite --config e2e/vite.isolated.ts --host 127.0.0.1 --port 5467 --strictPort', cwd: '..', port: 5467 },
})
