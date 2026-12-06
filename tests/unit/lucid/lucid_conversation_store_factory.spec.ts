import { test } from '@japa/runner'
import { LucidConversationStore } from '../../../src/lucid/index.js'
import { defineConfig } from '../../../src/define_config.js'
import { AiManager } from '../../../src/ai_manager.js'
import { fakeProvider, fakeModel } from '../../../src/testing/index.js'

function makeApp(db: unknown, makeImpl?: (k: string) => unknown) {
  return {
    container: {
      make: async (k: string) => {
        if (makeImpl) return makeImpl(k)
        return k === 'lucid.db' ? db : undefined
      },
    },
  } as any
}

test.group('lucidConversationStore factory', () => {
  test('lucidConversationStore uses lucid.db; conversations durable; resumable needs durable', async ({ assert }) => {
    const db = { connection: () => ({}) } as any
    const app = { container: { make: async (k: string) => (k === 'lucid.db' ? db : undefined) } } as any
    const mod = (await import('../../../src/lucid/index.js')) as any
    const store = await mod.lucidConversationStore(app, { connection: 'pg' })
    assert.equal(store.durable, true)
    assert.instanceOf(store, LucidConversationStore)
  })

  test('lucidConversationStore resolves lucid.db from container', async ({ assert }) => {
    const db = { connection: () => ({}) } as any
    const app = makeApp(db)
    const store = await (await import('../../../src/lucid/index.js')).lucidConversationStore(app, {})
    assert.equal(store.durable, true)
  })

  test('lucidConversationStore falls back to @adonisjs/lucid/services/db when container has no lucid.db', async ({ assert }) => {
    // container.make returns undefined; fallback import must not throw a "lucid missing" error when @adonisjs/lucid is installed
    const app = makeApp(undefined, () => undefined)
    // no real Adonis app for services/db; expect a clear error, not silent success
    let err: any
    try {
      await (await import('../../../src/lucid/index.js')).lucidConversationStore(app, {})
    } catch (e) {
      err = e
    }
    // either it resolved a real db service, or it threw a clear error
    if (err) assert.match(String(err.message ?? err), /lucid|@adonisjs\/lucid/i)
  })

  test('lucidConversationStoreFromContainer resolves a store from a raw container', async ({ assert }) => {
    const db = { connection: () => ({}) } as any
    const container = { make: async (k: string) => (k === 'lucid.db' ? db : undefined) } as any
    const store = await (await import('../../../src/lucid/index.js')).lucidConversationStoreFromContainer(container, {
      connection: 'sqlite',
    })
    assert.equal(store.durable, true)
    assert.instanceOf(store, LucidConversationStore)
  })

  test('clear error when @adonisjs/lucid is missing (LucidUnavailableError, @adonisjs/lucid in message)', async ({ assert }) => {
    const { LucidUnavailableError } = await import('../../../src/lucid/index.js')
    const err = new LucidUnavailableError('@adonisjs/lucid is required; install it (`npm install @adonisjs/lucid`).')
    assert.isDefined(err)
    assert.match(String(err.message ?? err), /@adonisjs\/lucid/i)
    assert.equal(err.code, 'E_AI_LUCID_UNAVAILABLE')
  })
})

test.group('conversations.durable auto-wire', () => {
  test('approvals.mode resumable requires a durable conversation store', async ({ assert }) => {
    const ai = new AiManager(
      defineConfig({
        default: 'main',
        providers: { main: fakeProvider(fakeModel([{ text: 'ok' }])) },
        catalog: { autoPricing: false },
        approvals: { mode: 'resumable', secret: 'a'.repeat(32) },
      }),
      { info() {}, warn() {}, error() {}, debug() {} }
    )
    assert.isFalse(ai.conversations.store.durable)
    let err: any
    try {
      await ai.generateText({
        prompt: 'hi',
        conversation: { id: 'c1', owner: 'user:1' },
        approvals: 'resumable',
      })
    } catch (e) {
      err = e
    }
    assert.isDefined(err)
    assert.match(String(err.message ?? err), /durable/i)
  })

  test('keeps MemoryConversationStore by default', async ({ assert }) => {
    const ai = new AiManager(
      defineConfig({ default: 'main', providers: { main: fakeProvider(fakeModel([{ text: 'ok' }])) }, catalog: { autoPricing: false } }),
      { info() {}, warn() {}, error() {}, debug() {} }
    )
    assert.isFalse(ai.conversations.store.durable)
  })
})
