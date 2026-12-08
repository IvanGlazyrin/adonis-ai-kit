import { test } from '@japa/runner'
import AiProvider from '../../../providers/ai_provider.js'
import type { AiManager } from '../../../src/ai_manager.js'

function makeApp(aiConfig: any, db: any) {
  const bindings = new Map<string, unknown>()
  const app: any = {
    config: { get: (key: string, fallback?: unknown) => (key === 'ai' ? aiConfig : fallback) },
    container: {
      singleton: (key: string, factory: () => Promise<unknown>) => bindings.set(key, factory),
      make: async (key: string) => {
        if (key === 'lucid.db') return db
        return {}
      },
      hasBinding: (key: string) => key === 'lucid.db',
    },
  }
  return { app, bindings }
}

const providers = { main: { driver: 'openai', apiKey: 'x' } }

test.group('AiProvider auto-wires conversations.durable / store=lucid', () => {
  test('conversations.durable=true + Lucid -> durable LucidConversationStore; MemoryConversationStore otherwise', async ({ assert }) => {
    const db = { connection: () => ({}) } as any
    const { app, bindings } = makeApp({ default: 'main', providers, conversations: { durable: true } }, db)
    new AiProvider(app).register()
    const ai = (await (bindings.get('ai') as () => Promise<AiManager>)()) as AiManager
    assert.isTrue(ai.conversations.store.durable)
    assert.equal((ai.conversations.store as any).constructor.name, 'LucidConversationStore')
  })

  test("conversations.store==='lucid' + Lucid -> durable; approvals.mode resumable + durable", async ({ assert }) => {
    const db = { connection: () => ({}) } as any
    const { app, bindings } = makeApp(
      { default: 'main', providers, conversations: { store: 'lucid' }, approvals: { mode: 'resumable', secret: 'a'.repeat(32) } },
      db
    )
    new AiProvider(app).register()
    const ai = (await (bindings.get('ai') as () => Promise<AiManager>)()) as AiManager
    assert.isTrue(ai.conversations.store.durable)
    assert.equal(ai.getConfig().approvals?.mode, 'resumable')
  })

  test('no conversations config -> MemoryConversationStore (not durable)', async ({ assert }) => {
    const db = { connection: () => ({}) } as any
    const { app, bindings } = makeApp({ default: 'main', providers }, db)
    new AiProvider(app).register()
    const ai = (await (bindings.get('ai') as () => Promise<AiManager>)()) as AiManager
    assert.isFalse(ai.conversations.store.durable)
  })

  test('no conversations.durable and no store -> MemoryConversationStore', async ({ assert }) => {
    const { app, bindings } = makeApp({ default: 'main', providers, conversations: {} }, undefined)
    app.container.make = async (key: string) => (key === 'lucid.db' ? (() => { throw new Error('no') })() : {})
    app.container.hasBinding = () => false
    new AiProvider(app).register()
    const ai = (await (bindings.get('ai') as () => Promise<AiManager>)()) as AiManager
    assert.isFalse(ai.conversations.store.durable)
  })

  test('warmup resolving ai skips wireLucidConversations: no lucid.db access', async ({ assert }) => {
    const made: string[] = []
    const bindings = new Map<string, unknown>()
    const app: any = {
      getMode: () => 'warmup',
      config: {
        get: (key: string, fallback?: unknown) =>
          key === 'ai' ? { default: 'main', providers, conversations: { store: 'lucid' } } : fallback,
      },
      container: {
        singleton: (key: string, factory: () => Promise<unknown>) => bindings.set(key, factory),
        make: async (key: string) => {
          made.push(key)
          return {}
        },
        hasBinding: () => true,
      },
    }
    new AiProvider(app).register()
    const ai = (await (bindings.get('ai') as () => Promise<AiManager>)()) as AiManager
    assert.isDefined(ai)
    // Only the manager's own services are resolved; `lucid.db` is never touched in warmup.
    assert.deepEqual(made, ['logger', 'emitter'])
  })
})
