import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

const root = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  testDir: '.',
  testMatch: /(mobile-sweep|mobile-flows)\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'e2e-results/mobile-sweep.json' }]],
  use: {
    baseURL: 'http://localhost:5173',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  webServer: [
    {
      command: 'npx tsx src/index.ts',
      port: 3001,
      cwd: resolve(root, '../..') + '\\server',
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: 'npx vite --port 5173',
      port: 5173,
      cwd: resolve(root, '..'),
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
  projects: [
    { name: 'sweep-pixel5-chromium', use: { ...devices['Pixel 5'] } },
    { name: 'sweep-iphone-webkit', use: { ...devices['iPhone 14'] } },
    {
      name: 'sweep-firefox-mobile',
      use: {
        ...devices['Pixel 5'],
        browserName: 'firefox',
      },
    },
    {
      name: 'sweep-small-320',
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 320, height: 640 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
})
