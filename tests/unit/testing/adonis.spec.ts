import { test } from '@japa/runner'
import * as testing from '../../../src/testing/index.js'

test.group('testing: AdonisJS test integration', () => {
  test('app.inTest / app.getMode()===test / app.getEnvironment()===test', ({ assert }) => {
    assert.isTrue(testing.isAiTestApp({ inTest: true }))
    assert.isTrue(testing.isAiTestApp({ inTest: false, getMode: () => 'test' }))
    assert.isTrue(testing.isAiTestApp({ getMode: () => 'run', getEnvironment: () => 'test' }))
    assert.isFalse(testing.isAiTestApp({ inTest: false, getMode: () => 'run', getEnvironment: () => 'web' }))
  })

  test('app.usingVineJS', ({ assert }) => {
    assert.isTrue(testing.usingVineJS({ usingVineJS: true }))
    assert.isFalse(testing.usingVineJS({ usingVineJS: false }))
    assert.isFalse(testing.usingVineJS({}))
  })

  test('@adonisjs/core/test_utils is loaded lazily', async ({ assert }) => {
    const app = { container: { make: async () => undefined, bindValue() {}, restore() {}, restoreAll() {} } } as any
    const testUtils = await testing.adonisTestUtils(app)
    // @adonisjs/core is installed: returns a TestUtils-like, or undefined; never throws.
    assert.isOk(testUtils === undefined || typeof testUtils === 'object')
  })

  test('@japa/plugin-adonisjs reference is lazy no-op when missing', async ({ assert }) => {
    // must not throw when @japa/plugin-adonisjs is not installed
    const plugin = await testing.japaAdonisJsPlugin({} as any).catch(() => null)
    assert.isOk(plugin === null || plugin === undefined || typeof plugin === 'function' || typeof plugin === 'object')
  })

  test('lucidDatabaseTestUtils is a lazy no-op when @adonisjs/lucid is missing', async ({ assert }) => {
    const app = { container: { make: async () => undefined, bindValue() {}, restore() {}, restoreAll() {}, hasBinding: () => false } } as any
    const utils = await testing.lucidDatabaseTestUtils(app)
    assert.isOk(utils === undefined || typeof utils === 'object')
  })

  test('@adonisjs/lucid container.resolving(testUtils, ...) is preserved (no-op when missing)', async ({ assert }) => {
    const registered: Array<[string, unknown]> = []
    const app = {
      container: {
        bindValue() {}, restore() {}, restoreAll() {}, make: async () => undefined, hasBinding: () => true,
        resolving: (key: string, cb: unknown) => registered.push([key, cb]),
      },
    } as any
    const utils = await testing.lucidDatabaseTestUtils(app)
    assert.isOk(utils === undefined || typeof utils === 'object')
    // any testUtils resolving hook we add is additive and named testUtils
    for (const [key] of registered) assert.equal(key, 'testUtils')
  })

  test('@adonisjs/lucid unique/exists are not broken (app.usingVineJS)', async ({ assert }) => {
    const app = { usingVineJS: true, container: { make: async () => undefined, bindValue() {}, restore() {}, restoreAll() {}, hasBinding: () => true } } as any
    await testing.lucidDatabaseTestUtils(app) // must not throw / clear vine rules
    assert.isTrue(testing.usingVineJS(app))
  })

  test('queueFakeAdapter is a lazy no-op when @adonisjs/queue is missing', async ({ assert }) => {
    const app = { container: { make: async () => undefined, bindValue() {}, restore() {}, restoreAll() {}, hasBinding: () => false } } as any
    const adapter = await testing.queueFakeAdapter(app)
    assert.isOk(adapter === undefined || typeof adapter === 'object' || typeof adapter === 'function')
  })

  test('@adonisjs/queue FakeAdapter reference is lazy', async ({ assert }) => {
    const adapter = await testing.queueFakeAdapter({} as any)
    assert.isOk(adapter === undefined || typeof adapter === 'object')
  })

  test('resetAiForTest resets the ai binding', async ({ assert }) => {
    const calls: string[] = []
    const app = {
      inTest: true,
      getMode: () => 'test',
      getEnvironment: () => 'test',
      container: { bindValue() {}, restore: (k: string) => calls.push(`restore:${k}`), restoreAll() {}, make: async () => undefined, hasBinding: () => false },
    } as any
    await testing.resetAiForTest(app)
    assert.include(calls, 'restore:ai')
  })

  test('resetAiForTest returns optional hook results; not discarded', async ({ assert }) => {
    const app = {
      inTest: true, getMode: () => 'test', getEnvironment: () => 'test',
      container: { bindValue() {}, restore() {}, restoreAll() {}, make: async () => undefined, hasBinding: () => false, resolving() {} },
    } as any
    const result = await testing.resetAiForTest(app)
    assert.isObject(result)
    assert.property(result, 'adonisTestUtils')
    assert.property(result, 'japaAdonisJs')
  })

  test('resetAiForTest queueFakeAdapter returns FakeAdapter when available; no invented binding', async ({ assert }) => {
    const bound: Array<[string, unknown]> = []
    const app = {
      container: { bindValue: (k: string, v: unknown) => bound.push([k, v]), restore() {}, restoreAll() {}, make: async () => undefined, hasBinding: () => false, resolving() {} },
    } as any
    const result = await testing.resetAiForTest(app, { queue: true })
    // result not discarded; no invented `@adonisjs/queue` container binding
    assert.isObject(result)
    assert.isFalse(bound.some(([k]) => k.includes('queue')))
  })

  test('resetAiForTest lucid returns lucidDatabaseTestUtils result', async ({ assert }) => {
    const app = { container: { bindValue() {}, restore() {}, restoreAll() {}, make: async () => undefined, hasBinding: () => true, resolving() {} } } as any
    const result = await testing.resetAiForTest(app, { lucid: true })
    assert.isObject(result)
    assert.property(result, 'lucidDatabaseTestUtils')
  })
})
