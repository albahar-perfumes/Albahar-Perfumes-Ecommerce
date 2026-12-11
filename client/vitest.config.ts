import { defineConfig } from 'vitest/config'

// Unit tests cover pure logic only, so they run in plain Node (no DOM).
export default defineConfig({
  test: {
    include: ['src/tests/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['src/tests/setup.ts'],
  },
})
