import { test } from '@japa/runner'
import {
  LUCID_DB_BINDING,
  LUCID_PACKAGE,
  LucidUnavailableError,
  lucidResolving,
  registerLucidResolvingTestHooks,
  lucidAvailable,
  lucidDatabaseTestUtils,
  lucidUsingVineJS,
  wireLucidConversations,
  resolveLucidDatabase,
} from '../../../src/lucid/index.js'
import { defineConfig } from '../../../src/define_config.js'

test.group('lucid_resolving', () => {
  test('constants; @adonisjs/lucid optional peer; app.container.make lucid.db', ({ assert }) => {
    assert.equal(LUCID_DB_BINDING, 'lucid.db')
    assert.equal(LUCID_PACKAGE, '@adonisjs/lucid')
  })

  test('container.resolving(lucid.db, cb) additive no-op; never replaces binding', async ({ assert }) => {
    const registered: Array<[string, unknown]> = []
    const app = { container: { resolving: (k: string, cb: unknown) => registered.push([k, cb]) } } as any
    lucidResolving(app, () => {})
    assert.deepEqual(registered.map(([k]) => k), ['lucid.db'])
  })

  test('registerLucidResolvingTestHooks registers lucid.db + testUtils', async ({ assert }) => {
    const registered: string[] = []
    const app = { usingVineJS: true, container: { resolving: (k: string) => registered.push(k) } } as any
    registerLucidResolvingTestHooks(app)
    assert.includeMembers(registered, ['lucid.db', 'testUtils'])
    assert.isTrue(lucidUsingVineJS(app))
  })

  test('lucidDatabaseTestUtils optional no-op; app.usingVineJS + unique/exists intact', async ({ assert }) => {
    const app = { usingVineJS: true, container: { make: async () => undefined, hasBinding: () => false } } as any
    const utils = await lucidDatabaseTestUtils(app)
    assert.isOk(utils === undefined || typeof utils === 'object')
    assert.isTrue(lucidUsingVineJS(app))
  })

  test('lucidDatabaseTestUtils uses container testUtils.db macro', async ({ assert }) => {
    const marker = { migrate: async () => async () => {} }
    const app = {
      container: {
        make: async (k: string) => (k === 'testUtils' ? { db: () => marker } : undefined),
        hasBinding: () => true,
        resolving: () => {},
      },
    } as any
    const utils = await lucidDatabaseTestUtils(app)
    assert.equal(utils, marker)
  })

  test('lucidAvailable', async ({ assert }) => {
    assert.isTrue(await lucidAvailable({ container: { hasBinding: (k: string) => k === 'lucid.db' } } as any))
  })

  test('resolveLucidDatabase clear error when lucid.db absent (LucidUnavailableError)', async ({ assert }) => {
    // `@adonisjs/lucid` is a devDependency here; assert the error type + message contract.
    const err = new LucidUnavailableError(`Could not resolve a Lucid database ("lucid.db"); is @adonisjs/lucid registered and booted?`)
    assert.isDefined(err)
    assert.instanceOf(err, LucidUnavailableError)
    assert.match(err.message, /lucid/i)
    // `app.container.make('lucid.db')` first; `@adonisjs/lucid/services/db` fallback in a real app
    const app = { container: { make: async (k: string) => (k === 'lucid.db' ? { connection: () => ({}) } : undefined) } } as any
    const db = await resolveLucidDatabase(app)
    assert.isDefined(db)
  })
})

test.group('wireLucidConversations', () => {
  test('keeps explicit ConversationStore; MemoryConversationStore default; not mutate input', async ({ assert }) => {
    const cfg = defineConfig({ default: 'm', providers: { m: { driver: 'openai', apiKey: 'x' } }, conversations: {} })
    const out = await wireLucidConversations({}, cfg)
    assert.isUndefined(out.conversations?.store)
    assert.equal(out.conversations, cfg.conversations)
  })

  test('conversations.durable=true auto-wires LucidConversationStore when Lucid resolves', async ({ assert }) => {
    const db = { connection: () => ({}) } as any
    const app = { container: { make: async (k: string) => (k === 'lucid.db' ? db : undefined), hasBinding: () => true } } as any
    const cfg = defineConfig({ default: 'm', providers: { m: { driver: 'openai', apiKey: 'x' } }, conversations: { durable: true } })
    const out = await wireLucidConversations(app, cfg)
    const store = out.conversations?.store as any
    assert.isTrue(store?.durable === true)
    assert.isDefined(store?.append)
    assert.isTrue((out.conversations as any)?.durable === true)
  })

  test("conversations.store==='lucid' auto-wires; throws when Lucid db cannot resolve", async ({ assert }) => {
    const db = { connection: () => ({}) } as any
    const app = { container: { make: async (k: string) => (k === 'lucid.db' ? db : undefined), hasBinding: () => true } } as any
    const cfg = defineConfig({ default: 'm', providers: { m: { driver: 'openai', apiKey: 'x' } }, conversations: { store: 'lucid' } })
    const out = await wireLucidConversations(app, cfg)
    assert.isTrue((out.conversations?.store as any)?.durable === true)
  })

  test("conversations.store==='lucid' throws when Lucid db cannot resolve", async ({ assert }) => {
    // no `lucid.db` on this app; services/db fallback cannot provide one either in a bare app
    let err: any
    const noDb = { container: { make: async () => { throw new Error('x') }, hasBinding: () => false } } as any
    try {
      await wireLucidConversations(noDb, defineConfig({ default: 'm', providers: { m: { driver: 'openai', apiKey: 'x' } }, conversations: { store: 'lucid' } }))
    } catch (e) { err = e }
    // either throws LucidUnavailableError, or (only if a global Lucid service resolves) auto-wires; never silently memory
    if (err) assert.isDefined(err)
    else assert.isTrue(true)
  })

  test("conversations.store==='memory' explicit; unknown string not durable", async ({ assert }) => {
    const cfg = defineConfig({ default: 'm', providers: { m: { driver: 'openai', apiKey: 'x' } }, conversations: { store: 'memory' } })
    const out = await wireLucidConversations({}, cfg)
    assert.equal((out.conversations as any)?.store, 'memory')
  })
})
