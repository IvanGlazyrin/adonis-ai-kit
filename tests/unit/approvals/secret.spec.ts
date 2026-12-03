import { inspect } from 'node:util'
import { test } from '@japa/runner'
import {
  APPROVAL_SECRET_MIN_BYTES,
  ApprovalSecret,
  approvalSecret,
} from '../../../src/approvals/secret.js'

// Step 4 verbatim test from the task brief (ESM form; `approvalSecret`, min 32 bytes, redaction).
test('env via @adonisjs/env; approval secret redaction; min 32 bytes; no secret in JSON/inspect', ({ assert }) => {
  const secret = approvalSecret('x'.repeat(32))
  assert.equal(JSON.stringify(secret), '"[redacted]"')
  assert.equal(String(secret), '[redacted]')
  assert.equal(inspect(secret), '[redacted]')
  assert.throws(() => approvalSecret('short'), /at least 32 bytes/)
})

test('APPROVAL_SECRET_MIN_BYTES is 32', ({ assert }) => {
  assert.equal(APPROVAL_SECRET_MIN_BYTES, 32)
})

test('approvalSecret wraps a 32-byte string', ({ assert }) => {
  const secret = approvalSecret('x'.repeat(32))
  assert.instanceOf(secret, ApprovalSecret)
  assert.equal(secret.reveal(), 'x'.repeat(32))
})

test('approvalSecret accepts 32-byte Uint8Array; rejects shorter', ({ assert }) => {
  const bytes = new Uint8Array(32).fill(7)
  assert.instanceOf(approvalSecret(bytes), ApprovalSecret)
  assert.throws(() => approvalSecret(new Uint8Array(31)), /at least 32 bytes/)
})

test('secret never leaks in JSON, String, inspect, or keys', ({ assert }) => {
  const value = 'SUPER-SECRET-VALUE-' + 'x'.repeat(32)
  const secret = approvalSecret(value)
  const json = JSON.stringify({ approvals: { secret } })
  assert.notInclude(json, 'SUPER-SECRET-VALUE')
  assert.include(json, '[redacted]')
  assert.notInclude(String(secret), 'SUPER-SECRET-VALUE')
  assert.notInclude(inspect(secret), 'SUPER-SECRET-VALUE')
  assert.notInclude(inspect({ secret }), 'SUPER-SECRET-VALUE')
  assert.equal(secret.toJSON(), '[redacted]')
  assert.equal(secret.toString(), '[redacted]')
})
