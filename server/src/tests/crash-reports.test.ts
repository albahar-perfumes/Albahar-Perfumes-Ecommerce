import { it } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

for (const [name, code, answers] of [
  ['an uncaught error', "throw new Error('test crash')", true],
  ['a rejected promise while Sentry never answers', "Promise.reject(new Error('test crash'))", false],
] as const) it(`reports ${name} to Sentry, then exits`, async () => {
  const root = mkdtempSync(join(tmpdir(), 'crash-')), reports: string[] = []
  const sentry = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    reports.push((req.headers['content-encoding'] === 'gzip' ? gunzipSync(body) : body).toString())
    if (answers) res.end('{}')
  }).listen(0, '127.0.0.1')
  await once(sentry, 'listening')

  const server = spawn(process.execPath, ['--import', 'tsx', '--import', './src/instrument.ts',
    '--import', `data:text/javascript,process.once('message', () => setTimeout(() => { ${code} }))`, 'src/index.ts'], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)), stdio: ['ignore', 'pipe', 'ignore', 'ipc'],
    env: {
      ...process.env, NODE_ENV: 'test', PORT: '0', DATABASE_PATH: join(root, 'store.db'),
      SENTRY_DSN: `http://key@127.0.0.1:${(sentry.address() as AddressInfo).port}/1`,
      // Set but empty, so a developer's .env cannot connect this server to real services.
      ELASTICSEARCH_URL: '', KAPSO_API_KEY: '',
      ADMIN_EMAIL: 'owner@shop.test', ADMIN_PASSWORD: 'crash-test-only',
    },
  })
  const exited = once(server, 'exit')
  try {
    let output = ''
    for await (const chunk of server.stdout!.iterator({ destroyOnReturn: false })) if ((output += chunk).includes('Server running')) break
    server.stdout!.resume()
    server.send('crash')
    const [exitCode] = await Promise.race([exited, new Promise<never>((_, reject) => { setTimeout(() => reject(new Error('The server did not exit')), 5000).unref() })])
    assert.equal(exitCode, 1)
    assert.ok(reports.some(report => report.includes('"value":"test crash"')), 'Sentry got no report')
  } finally {
    server.kill()
    await exited
    sentry.closeAllConnections()
    sentry.close()
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
})
