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
    // `restore('ai')` is enough; `restoreAll()` (which clears unrelated swaps) is only a fallback.
    assert.deepEqual(events, ['bind:ai', 'fn', 'restore:ai'])
  })

  test('withFakeAi falls back to restoreAll when restore is unavailable', async ({ assert }) => {
    const events: string[] = []
    const app = {
      container: {
        bindValue: (k: string) => events.push(`bind:${k}`),
        restoreAll: () => events.push('restoreAll'),
      },
    } as any

    await testing.withFakeAi(app, { fake: true }, async () => {})
    assert.include(events, 'restoreAll')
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

  test('withFakeAi does not rebind original to undefined when binding unconfirmed', async ({ assert }) => {
    const bound: unknown[] = []
    const app = {
      container: {
        bindValue: (_k: string, v: unknown) => bound.push(v),
        restore() {}, restoreAll() {},
        make: async () => undefined, // resolves undefined
        hasBinding: () => true, // claims bound but make -> undefined
      },
    } as any
    await testing.withFakeAi(app, { fake: 1 }, async () => {})
    assert.isFalse(bound.includes(undefined)) // never rebind `'ai'` to undefined
    assert.lengthOf(bound.filter((v) => (v as { fake?: number } | null)?.fake === 1), 1)
  })

  test('withFakeAi does not rebind when hasBinding missing', async ({ assert }) => {
    const bound: unknown[] = []
    const app = { container: { bindValue: (_k: string, v: unknown) => bound.push(v), restore() {}, restoreAll() {}, make: async () => undefined } } as any
    await testing.withFakeAi(app, { fake: 1 }, async () => {})
    assert.isFalse(bound.includes(undefined))
  })

  test('withFakeConversationStore snapshots hadStore+previous together; restores absent key', async ({ assert }) => {
    const KEY = 'ai.conversations.store'
    const original = new MemoryConversationStore()
    const sets: Array<[string, unknown]> = []
    const config = {
      has: (_k: string) => false, // has missing/false
      get: (k: string) => (k === KEY ? original : undefined), // but get returns value
      set: (k: string, v: unknown) => { sets.push([k, v]) },
    }
    const app = { config, container: { bindValue() {}, restore() {}, restoreAll() {} } } as any

    await testing.withFakeConversationStore(app, new MemoryConversationStore(), async () => {})

    const restored = sets.filter(([k]) => k === KEY).map(([, v]) => v)
    assert.include(restored, original) // previous captured + restored; not discarded
  })

  test('withFakeConversationStore restores previous when hadStore; clears when absent', async ({ assert }) => {
    const KEY = 'ai.conversations.store'
    const previous = new MemoryConversationStore()
    const sets: Array<[string, unknown]> = []
    const app = {
      config: { has: (k: string) => k === KEY, get: (k: string) => (k === KEY ? previous : undefined), set: (k: string, v: unknown) => { sets.push([k, v]) } },
      container: { bindValue() {}, restore() {}, restoreAll() {} },
    } as any
    await testing.withFakeConversationStore(app, new MemoryConversationStore(), async () => {})
    const restored = sets.filter(([k]) => k === KEY).map(([, v]) => v)
    assert.include(restored, previous)
  })
})
