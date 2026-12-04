import { test } from '@japa/runner'
import * as testing from '../../../src/testing/index.js'
import { MemoryConversationStore } from '../../../src/conversations/index.js'

test.group('testing: withFakeAi', () => {
  test('withFakeAi restores on throw', async ({ assert }) => {
    const app = { container: { bindValue: () => undefined, restore: () => undefined, make: async () => undefined } } as any
    await assert.rejects(() => testing.withFakeAi(app, {}, async () => { throw new Error('x') }))
  })

  test('withFakeAi binds the fake, runs fn, restores in finally', async ({ assert }) => {
    const events: string[] = []
    const app = {
      container: {
        bindValue: (k: string) => events.push(`bind:${k}`),
        restore: (k: string) => events.push(`restore:${k}`),
        restoreAll: () => events.push('restoreAll'),
      },
    } as any

    const result = await testing.withFakeAi(app, { fake: true }, async (fake) => {
      events.push('fn')
      assert.deepEqual(fake, { fake: true })
      return 42
    })

    assert.equal(result, 42)
    assert.deepEqual(events, ['bind:ai', 'fn', 'restore:ai'])
  })

  test('withFakeAi restores in finally on throw', async ({ assert }) => {
    const events: string[] = []
    const app = {
      container: { bindValue: () => events.push('bind'), restore: () => events.push('restore'), restoreAll: () => events.push('restoreAll') },
    } as any

    await assert.rejects(() =>
      testing.withFakeAi(app, {}, async () => { throw new Error('boom') })
    )
    assert.include(events, 'restore')
  })

  test('withFakeConversationStore binds a store, runs fn, restores', async ({ assert }) => {
    const store = new MemoryConversationStore()
    const app = {
      config: {
        _store: undefined as unknown,
        has(key: string) { return key === 'ai.conversations.store' && this._store !== undefined },
        get(key: string) { return key === 'ai.conversations.store' ? this._store : undefined },
        set(key: string, value: unknown) { if (key === 'ai.conversations.store') this._store = value },
      },
      container: { bindValue() {}, restore() {}, restoreAll() {} },
    } as any

    const result = await testing.withFakeConversationStore(app, store, async (s) => {
      assert.strictEqual(s, store)
      assert.strictEqual(app.config.get('ai.conversations.store'), store)
      return 'ok'
    })

    assert.equal(result, 'ok')
    assert.isUndefined(app.config.get('ai.conversations.store'))
  })

  test('withFakeConversationStore restores on throw', async ({ assert }) => {
    const store = new MemoryConversationStore()
    const app = {
      config: { has: () => false, get: () => undefined, set() {} },
      container: { bindValue() {}, restore() {}, restoreAll() {} },
    } as any

    await assert.rejects(() => testing.withFakeConversationStore(app, store, async () => { throw new Error('x') }))
  })
})
