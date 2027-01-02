import assert from 'node:assert/strict'
import { it } from 'node:test'
import { usableResetLink } from '../../routes/auth.js'
import { createTestDb } from './helpers.js'

it('accepts only unused reset links strictly before their UTC expiry', t => {
  const db = createTestDb()
  t.after(() => db.close())
  // SQLite keeps 'now' fixed within a statement, including the exact expiry case.
  const valid = db.prepare(`
    WITH t(expires_at, used) AS (VALUES
      (strftime('%Y-%m-%dT%H:%M:%fZ', 'now', @offset), @used),
      (datetime('now', @offset), @used)
    ) SELECT count(*) FROM t WHERE ${usableResetLink}`).pluck()
  const count = (offset: string, used = 0) => valid.get({ offset, used })
  assert.equal(count('+1 hour'), 2)
  assert.equal(count('0 seconds'), 0)
  assert.equal(count('-1 second'), 0)
  assert.equal(count('+1 hour', 1), 0)
})
