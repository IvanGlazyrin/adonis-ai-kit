import { test } from '@japa/runner'
import * as testing from '../../../src/testing/index.js'

test.group('testing: AdonisJS reset', () => {
  test('resetAi restores; bindValue ai; not container.swap(ai); app.inTest', async ({ assert }) => {
    const calls: string[] = []
    const app = {
      inTest: true,
      getMode: () => 'test',
      getEnvironment: () => 'test',
      container: {
        bindValue: (k: string, _v: unknown) => calls.push(`bind:${k}`),
        restore: (k: string) => calls.push(`restore:${k}`),
        restoreAll: () => calls.push('restoreAll'),
        make: async () => undefined,
        alias: () => undefined,
        resolving: () => undefined,
        hasBinding: () => false,
      },
    } as any
    await (testing as any).bindFakeAi(app, { fake: true })
    await (testing as any).resetAi(app)
    assert.includeMembers(calls, ['bind:ai', 'restore:ai'])
  })

  test('resetAi awaits container.restore("ai") and also issues restoreAll; restoreAll works alone', async ({ assert }) => {
    const calls: string[] = []
    const appRestore = { container: { bindValue() {}, restore: (k: string) => calls.push(`restore:${k}`), restoreAll: () => calls.push('restoreAll') } } as any
    await testing.resetAi(appRestore)
    assert.include(calls, 'restore:ai')
    // The single @adonisjs/fold implementation issues both: restore/restoreAll only clear swaps.
    assert.include(calls, 'restoreAll')

    const calls2: string[] = []
    const appFallback = { container: { bindValue() {}, restoreAll: () => calls2.push('restoreAll') } } as any
    await testing.resetAi(appFallback)
    assert.include(calls2, 'restoreAll')
  })

  test('never calls container.swap("ai", ...)', async ({ assert }) => {
    let swapped = false
    const app = {
      container: { bindValue() {}, restore() {}, restoreAll() {}, swap: () => { swapped = true } },
    } as any
    await testing.bindFakeAi(app, {})
    await testing.bindAi(app, {})
    await testing.resetAi(app)
    await testing.restoreAi(app)
    assert.isFalse(swapped)
  })

  test('bindAi binds container.bindValue("ai", ai); bindFakeAi binds container.bindValue("ai", fake)', async ({ assert }) => {
    const bound: Array<[string, unknown]> = []
    const app = { container: { bindValue: (k: string, v: unknown) => bound.push([k, v]), restore() {}, restoreAll() {} } } as any
    const ai = { name: 'real' }
    const fake = { name: 'fake' }
    await testing.bindAi(app, ai)
    await testing.bindFakeAi(app, fake)
    assert.deepEqual(bound, [['ai', ai], ['ai', fake]])
  })

  test('restoreAi restores like resetAi', async ({ assert }) => {
    const calls: string[] = []
    const app = { container: { bindValue() {}, restore: (k: string) => calls.push(`restore:${k}`), restoreAll: () => calls.push('restoreAll') } } as any
    await testing.restoreAi(app)
    assert.include(calls, 'restore:ai')
  })

  test('bindAi snapshots the original ai and resetAi re-binds it (fold has no public unbind)', async ({ assert }) => {
    const original = { name: 'original' }
    const bound: unknown[] = []
    const app = {
      container: {
        hasBinding: () => true,
        make: async () => original,
        bindValue: (_k: string, v: unknown) => bound.push(v),
        restore() {},
        restoreAll() {},
      },
    } as any

    await testing.bindAi(app, { name: 'fake' })
    await testing.resetAi(app)

    assert.deepEqual(bound, [{ name: 'fake' }, original])
  })

  test('bindAi never re-binds ai to undefined when the original resolves to undefined', async ({ assert }) => {
    const bound: unknown[] = []
    const app = {
      container: {
        hasBinding: () => true,
        make: async () => undefined,
        bindValue: (_k: string, v: unknown) => bound.push(v),
        restore() {},
        restoreAll() {},
      },
    } as any

    await testing.bindAi(app, { name: 'fake' })
    await testing.resetAi(app)

    assert.deepEqual(bound, [{ name: 'fake' }])
  })
})
