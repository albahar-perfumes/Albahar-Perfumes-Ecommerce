import { it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Database from 'better-sqlite3'
import { initializeDb, setTestDb } from '../../db/index.js'
import { seedDatabase } from '../../db/seed.js'
import { PERMISSIONS } from '../../lib/permissions.js'
import { createTestDb } from './helpers.js'

it('migrates the configured admin to owner and grants every permission to the other admins', t => {
  const db = new Database(':memory:')
  setTestDb(db)
  const previous = process.env.ADMIN_EMAIL
  t.after(() => {
    db.close()
    if (previous === undefined) delete process.env.ADMIN_EMAIL
    else process.env.ADMIN_EMAIL = previous
  })
  db.exec(readFileSync(new URL('../../db/schema.sql', import.meta.url), 'utf8'))
  db.exec(`INSERT INTO users (id, email, password_hash, name_ar, name_en, role, session_version) VALUES
    (1, 'shop@test.com', 'a', 'أ', 'Shop', 'admin', 3),
    (2, 'owner@test.com', 'b', 'ب', 'Owner', 'admin', 4),
    (3, 'buyer@test.com', 'c', 'ج', 'Buyer', 'customer', 5);
    INSERT INTO addresses (user_id, street, city, area) VALUES (3, 'Street', 'City', 'Area')`)
  process.env.ADMIN_EMAIL = 'buyer@test.com'
  assert.throws(initializeDb, /ADMIN_EMAIL/)
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1)
  process.env.ADMIN_EMAIL = 'owner@test.com'
  initializeDb()
  assert.deepEqual(db.prepare('SELECT id, role, session_version FROM users ORDER BY id').all(), [
    { id: 1, role: 'staff', session_version: 3 },
    { id: 2, role: 'owner', session_version: 4 },
    { id: 3, role: 'customer', session_version: 5 },
  ])
  assert.deepEqual(db.prepare('SELECT user_id FROM addresses').all(), [{ user_id: 3 }])
  assert.deepEqual(db.prepare('SELECT permission FROM staff_permissions WHERE user_id=1 ORDER BY permission').pluck().all(), [...PERMISSIONS].sort())
  assert.equal(db.prepare('SELECT 1 FROM staff_permissions WHERE user_id != 1').get(), undefined)
  assert.throws(() => db.exec("UPDATE users SET role='owner' WHERE id=1"), /UNIQUE/)
  assert.throws(() => db.exec("UPDATE users SET role='staff' WHERE id=2"), /owner/)
  assert.throws(() => db.exec('DELETE FROM users WHERE id=2'), /owner/)
  db.exec('DELETE FROM staff_permissions WHERE user_id=1')
  initializeDb()
  assert.equal(db.prepare('SELECT 1 FROM staff_permissions').get(), undefined)
})

it('requires owner credentials on first startup and seeds exactly one owner across restarts', t => {
  const db = createTestDb()
  t.after(() => db.close())
  const original = process.env
  process.env = { ...original, ADMIN_EMAIL: 'owner@test.com', ADMIN_PASSWORD: '' }
  t.after(() => { process.env = original })
  assert.throws(seedDatabase, /ADMIN_PASSWORD/)
  process.env.ADMIN_PASSWORD = 'fixture-password'
  seedDatabase()
  assert.deepEqual(db.prepare("SELECT price FROM prices WHERE variant_id IS NULL AND product_id IN (SELECT id FROM products WHERE sku IN ('CHAAR-ROYAL','BAK-JORAH-ROYAL')) ORDER BY price").all(), [{ price: 25 }, { price: 35 }])
  process.env.ADMIN_EMAIL = 'changed@test.com'
  seedDatabase()
  assert.deepEqual(db.prepare('SELECT email, role FROM users').all(), [{ email: 'owner@test.com', role: 'owner' }])
})
