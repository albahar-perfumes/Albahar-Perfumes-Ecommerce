import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Admin login for E2E specs, read from ADMIN_EMAIL / ADMIN_PASSWORD in the repo-root .env
// (the same values the server seeds the admin account with).
const envFile = resolve(dirname(fileURLToPath(import.meta.url)), '../../.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

function requireEnv(name: 'ADMIN_EMAIL' | 'ADMIN_PASSWORD'): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set. Add it to the repo-root .env to run admin E2E specs.`)
  return value
}

export const ADMIN_EMAIL = requireEnv('ADMIN_EMAIL')
export const ADMIN_PASSWORD = requireEnv('ADMIN_PASSWORD')
