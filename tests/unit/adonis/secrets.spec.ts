import { inspect } from 'node:util'
import { test } from '@japa/runner'
import {
  approvalsSecretFromEnv,
  readAppEnv,
  redactSecret,
  requireApprovalSecret,
  serializeAs,
} from '../../../src/adonis/index.js'
import { ApprovalSecret, approvalSecret } from '../../../src/approvals/secret.js'

const KEY32 = 'k'.repeat(32)

/** Minimal `@adonisjs/env` `Env`-like source. */
function envOf(values: Record<string, string | undefined>) {
  return {
    get(key: string, defaultValue?: string) {
      const value = values[key]
      return value === undefined ? defaultValue : value
    },
  }
}

test('readAppEnv uses env.get; no app.env', ({ assert }) => {
  const env = envOf({ FOO: 'bar' })
  assert.equal(readAppEnv(env, 'FOO'), 'bar')
  assert.equal(readAppEnv(env, 'MISSING', 'fallback'), 'fallback')
  assert.isUndefined(readAppEnv(env, 'MISSING'))
})

test('readAppEnv works against @adonisjs/env Env', async ({ assert }) => {
  const { Env } = await import('@adonisjs/env')
  const env = new Env({ OPENAI_API_KEY: 'sk-test' } as any)
  assert.equal(readAppEnv(env, 'OPENAI_API_KEY'), 'sk-test')
})

test('approvalsSecretFromEnv reads AI_APPROVAL_SECRET; fallback APP_KEY', ({ assert }) => {
  // primary
  const env1 = envOf({ AI_APPROVAL_SECRET: 'a'.repeat(32) })
  const s1 = approvalsSecretFromEnv(env1, 'AI_APPROVAL_SECRET', 'APP_KEY')
  assert.instanceOf(s1, ApprovalSecret)
  assert.equal(s1.reveal(), 'a'.repeat(32))

  // fallback to APP_KEY when primary missing
  const env2 = envOf({ APP_KEY: 'b'.repeat(32) })
  const s2 = approvalsSecretFromEnv(env2, 'AI_APPROVAL_SECRET', 'APP_KEY')
  assert.instanceOf(s2, ApprovalSecret)
  assert.equal(s2.reveal(), 'b'.repeat(32))

  // defaults: key AI_APPROVAL_SECRET, fallback APP_KEY
  const s3 = approvalsSecretFromEnv(envOf({ APP_KEY: 'c'.repeat(32) }))
  assert.equal(s3.reveal(), 'c'.repeat(32))
})

test('approvalsSecretFromEnv never accepts <32 bytes; never logs value', ({ assert }) => {
  const short = 'short-secret'
  assert.throws(() => approvalsSecretFromEnv(envOf({ AI_APPROVAL_SECRET: short }), 'AI_APPROVAL_SECRET', 'APP_KEY'), /at least 32 bytes/)
  // fallback value also must be >=32
  assert.throws(() => approvalsSecretFromEnv(envOf({ APP_KEY: short }), 'AI_APPROVAL_SECRET', 'APP_KEY'), /at least 32 bytes/)
  // missing both -> throw (no <32 accepted)
  assert.throws(() => approvalsSecretFromEnv(envOf({}), 'AI_APPROVAL_SECRET', 'APP_KEY'))

  const big = 'SUPER-SECRET-' + 'x'.repeat(32)
  const secret = approvalsSecretFromEnv(envOf({ AI_APPROVAL_SECRET: big }), 'AI_APPROVAL_SECRET', 'APP_KEY')
  assert.notInclude(JSON.stringify(secret), 'SUPER-SECRET-')
  assert.notInclude(inspect(secret), 'SUPER-SECRET-')
  // error message must not contain the value
  try {
    approvalsSecretFromEnv(envOf({ AI_APPROVAL_SECRET: 'short' }), 'AI_APPROVAL_SECRET', 'APP_KEY')
    assert.fail('should throw')
  } catch (error) {
    assert.notInclude(String((error as Error).message), 'short-secret')
    assert.notInclude(String((error as Error).message), 'short')
  }
})

test('approvalsSecretFromEnv returns ApprovalSecret compatible with approvalSecret', ({ assert }) => {
  const secret = approvalsSecretFromEnv(envOf({ AI_APPROVAL_SECRET: KEY32 }), 'AI_APPROVAL_SECRET', 'APP_KEY')
  assert.equal(JSON.stringify(secret), '"[redacted]"')
  assert.equal(String(secret), '[redacted]')
  assert.equal(secret.reveal(), KEY32)
})

test('requireApprovalSecret validates >=32 bytes; accepts ApprovalSecret; keeps approvalSecret', ({ assert }) => {
  const s = requireApprovalSecret('x'.repeat(32))
  assert.instanceOf(s, ApprovalSecret)
  assert.equal(s.reveal(), 'x'.repeat(32))
  // existing ApprovalSecret passthrough
  const existing = approvalSecret('y'.repeat(32))
  assert.equal(requireApprovalSecret(existing), existing)
  // Uint8Array
  assert.instanceOf(requireApprovalSecret(new Uint8Array(32)), ApprovalSecret)
  // rejects short / missing
  assert.throws(() => requireApprovalSecret('short'), /at least 32 bytes/)
  assert.throws(() => requireApprovalSecret(undefined))
  assert.throws(() => requireApprovalSecret(null))
  assert.throws(() => requireApprovalSecret(''))
})

test('redactSecret returns [redacted]; never reveals', ({ assert }) => {
  assert.equal(redactSecret('super-secret'), '[redacted]')
  assert.equal(redactSecret(new Uint8Array(32)), '[redacted]')
  assert.equal(redactSecret(approvalSecret('z'.repeat(32))), '[redacted]')
  assert.equal(redactSecret(undefined), '[redacted]')
})

test('serializeAs produces secret-safe output; no secret in JSON/inspect', ({ assert }) => {
  const secret = approvalSecret('q'.repeat(32))
  const out = serializeAs({ name: 'openai', apiKey: secret, token: 'raw-secret', nested: { password: 'p' } })
  const json = JSON.stringify(out)
  assert.notInclude(json, 'raw-secret')
  assert.notInclude(json, 'q'.repeat(32))
  assert.notInclude(json, 'password":"p"')
  assert.include(json, '[redacted]')
  assert.notInclude(inspect(out), 'raw-secret')
})
