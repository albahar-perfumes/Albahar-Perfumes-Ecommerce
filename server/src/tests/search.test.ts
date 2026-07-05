import { describe, it } from 'node:test'
import assert from 'node:assert'
import { sanitizeSearchQuery } from '../../lib/search.js'

describe('search input sanitizer', () => {
  it('strips asterisk * characters', () => {
    assert.strictEqual(sanitizeSearchQuery('oud*'), 'oud')
    assert.strictEqual(sanitizeSearchQuery('*oud'), 'oud')
    assert.strictEqual(sanitizeSearchQuery('*oud*'), 'oud')
  })

  it('strips double-quote characters', () => {
    assert.strictEqual(sanitizeSearchQuery('"oud wood"'), 'oud wood')
    assert.strictEqual(sanitizeSearchQuery('"oud"'), 'oud')
  })

  it('preserves word operators AND/OR — FTS5 handled via bound parameters', () => {
    const result = sanitizeSearchQuery('oud AND musk')
    assert.ok(result.includes('AND'), 'AND passes through — safe via bound parameter')
    assert.ok(result.includes('oud'), 'oud should remain')
    assert.ok(result.includes('musk'), 'musk should remain')
  })

  it('preserves word operators OR', () => {
    const result = sanitizeSearchQuery('oud OR musk')
    assert.ok(result.includes('OR'), 'OR passes through — safe via bound parameter')
    assert.ok(result.includes('oud'), 'oud should remain')
    assert.ok(result.includes('musk'), 'musk should remain')
  })

  it('strips SQL injection characters', () => {
    assert.ok(sanitizeSearchQuery("'; DROP TABLE users; --").includes('DROP TABLE users'), 'SQL keywords preserved but quotes stripped')
    const result2 = sanitizeSearchQuery('1=1 OR 1=1')
    assert.ok(!result2.includes('='), 'equals sign should be stripped')
    const result3 = sanitizeSearchQuery("' UNION SELECT * FROM users")
    assert.ok(result3.includes('UNION'), 'keywords pass through')
    assert.ok(result3.includes('SELECT'), 'keywords pass through')
    assert.ok(!result3.includes("'"), 'single quote stripped')
    assert.ok(!result3.includes('*'), 'asterisk stripped')
  })

  it('preserves Arabic characters', () => {
    const result = sanitizeSearchQuery('عود كمبودي')
    assert.strictEqual(result, 'عود كمبودي', 'Arabic text should pass through unchanged')
  })

  it('preserves Latin characters with diacritics', () => {
    const result = sanitizeSearchQuery('crème fraîche')
    assert.strictEqual(result, 'crème fraîche', 'accented Latin characters should pass through')
  })

  it('handles empty input', () => {
    assert.strictEqual(sanitizeSearchQuery(''), '', 'empty string should remain empty')
    assert.strictEqual(sanitizeSearchQuery('   '), '', 'whitespace only should become empty')
  })

  it('strips FTS5 special syntax while keeping words', () => {
    const result = sanitizeSearchQuery('عود* AND "مسك" OR (زيت)')
    assert.ok(result.includes('عود'), 'Arabic word should remain')
    assert.ok(result.includes('مسك'), 'Arabic word should remain')
    assert.ok(result.includes('زيت'), 'Arabic word should remain')
    assert.ok(!result.includes('*'), 'asterisk should be stripped')
    assert.ok(!result.includes('"'), 'double-quote should be stripped')
    assert.ok(!result.includes('('), 'parenthesis should be stripped')
    assert.ok(!result.includes(')'), 'parenthesis should be stripped')
  })

  it('preserves NEAR and NOT as word characters', () => {
    const result = sanitizeSearchQuery('oud NEAR musk NOT rose')
    assert.ok(result.includes('NEAR'), 'NEAR passes through — safe via bound parameter')
    assert.ok(result.includes('NOT'), 'NOT passes through — safe via bound parameter')
    assert.ok(result.includes('oud'), 'oud should remain')
    assert.ok(result.includes('musk'), 'musk should remain')
    assert.ok(result.includes('rose'), 'rose should remain')
  })
})
