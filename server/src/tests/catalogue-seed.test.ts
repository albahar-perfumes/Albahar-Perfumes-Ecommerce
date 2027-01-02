import assert from 'node:assert/strict'
import { it } from 'node:test'
import { initializeDb } from '../../db/index.js'
import { seedDatabase } from '../../db/seed.js'
import { createTestDb, seedBasicTestData, seedTestUsers } from './helpers.js'

it('keeps the categories when staff delete the last product and restart', async t => {
  const db = createTestDb()
  t.after(() => db.close())
  await seedTestUsers(db)
  seedDatabase()
  const categories = db.prepare('SELECT id, slug FROM categories ORDER BY id')
  const original = categories.all()
  assert.ok(original.length > 0)
  assert.ok(db.prepare('SELECT 1 FROM products').get())

  db.exec('DELETE FROM products')
  initializeDb()
  seedDatabase()
  assert.equal(db.prepare('SELECT 1 FROM products').get(), undefined)
  assert.deepEqual(categories.all(), original)
})

it('leaves a catalogue cleared before the upgrade empty on startup', async t => {
  const db = createTestDb()
  t.after(() => db.close())
  await seedTestUsers(db)
  seedBasicTestData(db)
  db.exec('DELETE FROM products; DELETE FROM categories')

  initializeDb()
  seedDatabase()
  assert.equal(db.prepare('SELECT 1 FROM products').get(), undefined)
  assert.equal(db.prepare('SELECT 1 FROM categories').get(), undefined)
})
