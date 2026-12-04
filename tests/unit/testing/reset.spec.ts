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
    ;(testing as any).bindFakeAi(app, { fake: true })
    ;(testing as any).resetAi(app)
    assert.includeMembers(calls, ['bind:ai', 'restore:ai'])
  })

  test('resetAi uses container.restore("ai"); restoreAll is a fallback when restore is missing', ({ assert }) => {
    const calls: string[] = []
    const appRestore = { container: { bindValue() {}, restore: (k: string) => calls.push(`restore:${k}`), restoreAll: () => calls.push('restoreAll') } } as any
    testing.resetAi(appRestore)
    assert.include(calls, 'restore:ai')
    assert.notInclude(calls, 'restoreAll')

    const calls2: string[] = []
    const appFallback = { container: { bindValue() {}, restoreAll: () => calls2.push('restoreAll') } } as any
    testing.resetAi(appFallback)
    assert.include(calls2, 'restoreAll')
  })

  test('never calls container.swap("ai", ...)', ({ assert }) => {
    let swapped = false
    const app = {
      container: { bindValue() {}, restore() {}, restoreAll() {}, swap: () => { swapped = true } },
    } as any
    testing.bindFakeAi(app, {})
    testing.bindAi(app, {})
    testing.resetAi(app)
    testing.restoreAi(app)
    assert.isFalse(swapped)
  })

  test('bindAi binds container.bindValue("ai", ai); bindFakeAi binds container.bindValue("ai", fake)', ({ assert }) => {
    const bound: Array<[string, unknown]> = []
    const app = { container: { bindValue: (k: string, v: unknown) => bound.push([k, v]), restore() {}, restoreAll() {} } } as any
    const ai = { name: 'real' }
    const fake = { name: 'fake' }
    testing.bindAi(app, ai)
    testing.bindFakeAi(app, fake)
    assert.deepEqual(bound, [['ai', ai], ['ai', fake]])
  })

  test('restoreAi restores like resetAi', ({ assert }) => {
    const calls: string[] = []
    const app = { container: { bindValue() {}, restore: (k: string) => calls.push(`restore:${k}`), restoreAll: () => calls.push('restoreAll') } } as any
    testing.restoreAi(app)
    assert.include(calls, 'restore:ai')
  })
})
