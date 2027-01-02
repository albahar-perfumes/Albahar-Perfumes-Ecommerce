import assert from 'node:assert/strict'
import { it } from 'node:test'
import { contactFormSchema } from '../lib/schemas.js'

const form = { name: 'Sara', email: 'sara@example.test', phone: '50000002', subject: 'Order', message: 'Hello' }

it('trims contact fields and rejects blank names, subjects and messages', () => {
  for (const field of ['name', 'subject', 'message']) {
    assert.equal(contactFormSchema.safeParse({ ...form, [field]: ' \t ' }).success, false, field)
  }
  const padded = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, ` ${value} `]))
  assert.deepEqual(contactFormSchema.parse(padded), form)
})

it('accepts a missing phone for API callers and validates a supplied contact number', () => {
  assert.ok(contactFormSchema.safeParse({ ...form, phone: undefined }).success)
  assert.equal(contactFormSchema.parse({ ...form, phone: '+٩٦٥ ٥٠٠٠ ٠٠٠٢' }).phone, '+96550000002')
  for (const phone of ['   ', '5000abc0002', '500+00002']) {
    assert.equal(contactFormSchema.safeParse({ ...form, phone }).success, false, phone)
  }
})
