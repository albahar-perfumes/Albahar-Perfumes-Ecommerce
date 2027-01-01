import { it } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { resizedPhoto } from '../../lib/photos.js'
import { createFullTestApp } from './helpers.js'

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

it('resizes a photo once for each size and shows a replaced photo at once', async () => {
  const root = mkdtempSync(join(tmpdir(), 'photos-')), path = join(root, 'photo.png')
  const save = (background: string) => sharp({ create: { width: 900, height: 600, channels: 3, background } }).png().toFile(path)
  const resized = async (width: number) => {
    const photo = await resizedPhoto(path, statSync(path), width)
    assert.ok(Buffer.isBuffer(photo))
    return photo
  }
  try {
    await save('#f00')
    const [first, second] = await Promise.all([resized(400), resized(400)])
    assert.equal(first, second, 'Two requests at once share the work')
    assert.equal(await resized(400), first, 'A later request gets the kept photo')
    assert.equal((await sharp(await resized(200)).metadata()).width, 200)

    await save('#00f')
    const [r, , b] = await sharp(await resized(400)).raw().toBuffer()
    assert.ok(b > 200 && r < 50, 'The new photo is blue')

    // A copy can keep the size and the modification time of the file it replaces.
    const copy = async (background: string) => {
      const photo = await sharp({ create: { width: 900, height: 600, channels: 3, background } }).png().toBuffer()
      writeFileSync(path, Buffer.concat([photo, Buffer.alloc(20_000 - photo.length)]))
      utimesSync(path, 1_700_000_000, 1_700_000_000)
      return (await sharp(await resized(400)).raw().toBuffer())[0]
    }
    assert.ok(await copy('#00f') < 50)
    assert.ok(await copy('#f00') > 200, 'The new photo is red')
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
})

it('turns a sideways phone photo upright when staff upload it for a product', async () => {
  const uploads = mkdtempSync(join(tmpdir(), 'uploads-'))
  process.env.UPLOAD_DIR = uploads
  const app = await createFullTestApp()
  try {
    // Orientation 6 means the photo needs a quarter turn clockwise, so the red left side becomes the top.
    const red = await sharp({ create: { width: 200, height: 300, channels: 3, background: '#f00' } }).png().toBuffer()
    const photo = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#00f' } })
      .composite([{ input: red, left: 0, top: 0 }]).withMetadata({ orientation: 6 }).jpeg().toBuffer()
    const body = new FormData()
    body.append('images', new Blob([new Uint8Array(photo)], { type: 'image/jpeg' }), 'photo.jpg')
    const { token } = await app.loginAs('staff', ['edit_products_and_stock'])
    const res = await app.fetch('/api/admin/upload', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body })
    assert.equal(res.status, 200)
    const { data: [name] } = await res.json() as { data: string[] }
    const { data, info } = await sharp(readFileSync(join(uploads, name))).raw().toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height], [300, 400])
    const [r, , b] = data
    assert.ok(r > 200 && b < 50, 'The red side is at the top')
  } finally {
    app.server.close()
    delete process.env.UPLOAD_DIR
    rmSync(uploads, { recursive: true, force: true, maxRetries: 5 })
  }
})
