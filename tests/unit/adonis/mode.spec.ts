import { test } from '@japa/runner'
import { appMode, isConsole, isProduction, isTest, isWarmup } from '../../../src/adonis/index.js'

test('appMode returns the app mode', ({ assert }) => {
  assert.equal(appMode({ getMode: () => 'run' } as any), 'run')
  assert.equal(appMode({ getMode: () => 'console' } as any), 'console')
  assert.equal(appMode({ getMode: () => 'repl' } as any), 'repl')
  assert.equal(appMode({ getMode: () => 'test' } as any), 'test')
  assert.equal(appMode({ getMode: () => 'warmup' } as any), 'warmup')
})

test('appMode defaults to run when unknown', ({ assert }) => {
  assert.equal(appMode({} as any), 'run')
  assert.equal(appMode({ getMode: () => 'nonsense' } as any), 'run')
})

test('isWarmup detects warmup mode', ({ assert }) => {
  assert.isTrue(isWarmup({ getMode: () => 'warmup' } as any))
  assert.isFalse(isWarmup({ getMode: () => 'run' } as any))
  assert.isFalse(isWarmup({ getMode: () => 'test' } as any))
  assert.isFalse(isWarmup({} as any))
})

test('isTest detects test mode', ({ assert }) => {
  assert.isTrue(isTest({ getMode: () => 'test' } as any))
  assert.isFalse(isTest({ getMode: () => 'run' } as any))
  assert.isFalse(isTest({ getMode: () => 'warmup' } as any))
  assert.isFalse(isTest({} as any))
})

test('isConsole detects console mode', ({ assert }) => {
  assert.isTrue(isConsole({ getMode: () => 'console' } as any))
  assert.isFalse(isConsole({ getMode: () => 'repl' } as any))
  assert.isFalse(isConsole({ getMode: () => 'run' } as any))
  assert.isFalse(isConsole({} as any))
})

test('isProduction detects production environment', ({ assert }) => {
  assert.isTrue(isProduction({ inProduction: true } as any))
  assert.isTrue(isProduction({ nodeEnvironment: 'production' } as any))
  assert.isFalse(isProduction({ inProduction: false } as any))
  assert.isFalse(isProduction({ nodeEnvironment: 'development' } as any))
  assert.isFalse(isProduction({} as any))
})
