import { it } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address() as AddressInfo
  probe.close()
  await once(probe, 'close')
  return port
}

it('serves staff uploads from their own folder and catalogue photos from data/imgs', async () => {
  const root = mkdtempSync(join(tmpdir(), 'images-')), uploads = join(root, 'uploads')
  mkdirSync(uploads)
  const photo = sharp({ create: { width: 900, height: 1200, channels: 3, background: '#521912' } })
  await photo.clone().webp().toFile(join(uploads, 'book-cover.webp'))
  await photo.clone().png().toFile(join(uploads, 'photo.png'))
  // The same name as a catalogue photo, which stays first.
  await photo.clone().webp().toFile(join(uploads, 'banner-musk.webp'))

  const port = await freePort()
  const server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)), stdio: 'ignore',
    env: {
      ...process.env, NODE_ENV: 'test', PORT: String(port), DATABASE_PATH: join(root, 'store.db'), UPLOAD_DIR: uploads,
      // Set but empty, so a developer's .env cannot connect this server to real services.
      ELASTICSEARCH_URL: '', SENTRY_DSN: '', KAPSO_API_KEY: '',
      ADMIN_EMAIL: 'owner@shop.test', ADMIN_PASSWORD: 'images-test-only',
    },
  })
  const closed = once(server, 'exit')
  const image = async (path: string) => {
    const res = await fetch(`http://127.0.0.1:${port}/imgs/${path}`)
    assert.equal(res.status, 200, path)
    return sharp(Buffer.from(await res.arrayBuffer())).metadata()
  }
  try {
    for (let tries = 0; ; tries++) {
      if (await fetch(`http://127.0.0.1:${port}/api/health`).then(res => res.ok, () => false)) break
      assert.ok(tries < 300 && server.exitCode === null, 'The server did not start')
      await new Promise(resolve => { setTimeout(resolve, 100) })
    }
    const cover = await image('book-cover.webp?w=300')
    assert.deepEqual([cover.format, cover.width], ['webp', 300])
    assert.equal((await image('photo.png')).format, 'png')

    // Resized, because Express does not send an original file when a folder in its path starts with a dot.
    const catalogue = await sharp(fileURLToPath(new URL('../../../data/imgs/banner-musk.webp', import.meta.url))).resize({ width: 300 }).toBuffer({ resolveWithObject: true })
    const served = await image('banner-musk.webp?w=300')
    assert.deepEqual([served.width, served.height], [300, catalogue.info.height])
    assert.notEqual(served.height, cover.height)
    assert.equal((await fetch(`http://127.0.0.1:${port}/imgs/missing.webp`)).status, 404)
  } finally {
    server.kill()
    await closed
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
})
