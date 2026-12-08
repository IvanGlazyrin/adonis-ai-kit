import { test } from '@japa/runner'
import {
  BYOK_TABLES,
  DbLlmConfigService,
  NO_ENABLED_KEYS_MESSAGE,
  USER_LLM_MODELS_TABLE,
  USER_LLM_PROVIDERS_TABLE,
  dbLlmConfigService,
  providerApiKey,
  providerSecret,
  resolveUserModelChain,
  selectLlmChainForUser,
  serializeUserLlmProvider,
  userLlmModelFromRow,
  userLlmProviderFromRow,
  userModelResolver,
  type UserLlmDbLike,
  type UserLlmQueryLike,
  type UserLlmRow,
} from '../../../src/lucid/index.js'
import { AiException } from '../../../src/errors.js'
import { breakerKeyFor, credentialKey } from '../../../src/models/index.js'

/** Minimal thenable query builder over in-memory rows. */
class FakeQuery implements UserLlmQueryLike {
  private rows: UserLlmRow[]

  constructor(rows: UserLlmRow[]) {
    this.rows = rows.map((row) => ({ ...row }))
  }

  where(column: string, value: unknown): UserLlmQueryLike {
    this.rows = this.rows.filter((row) => String(row[column]) === String(value))
    return this
  }

  whereIn(column: string, values: unknown[]): UserLlmQueryLike {
    const allowed = new Set(values.map(String))
    this.rows = this.rows.filter((row) => allowed.has(String(row[column])))
    return this
  }

  orderBy(column: string, direction: 'asc' | 'desc' = 'asc'): UserLlmQueryLike {
    const factor = direction === 'asc' ? 1 : -1
    this.rows = [...this.rows].sort((a, b) => String(a[column]).localeCompare(String(b[column])) * factor)
    return this
  }

  then<TResult1 = UserLlmRow[], TResult2 = never>(
    onfulfilled?: ((value: UserLlmRow[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.rows).then(onfulfilled, onrejected)
  }

  async first(): Promise<UserLlmRow | null> {
    return this.rows[0] ?? null
  }
}

function fakeDb(tables: Record<string, UserLlmRow[]>): UserLlmDbLike {
  return { from: (table: string) => new FakeQuery(tables[table] ?? []) }
}

const PROVIDERS: UserLlmRow[] = [
  { id: 1, user_id: 10, provider_catalog_id: 'openai', api_key: 'sk-openai', is_enabled: true, is_default: false, priority: 5 },
  { id: 2, user_id: 10, provider_catalog_id: 'anthropic', api_key: 'sk-anthropic', is_enabled: true, is_default: true, priority: 9 },
  { id: 3, user_id: 10, provider_catalog_id: 'groq', api_key: '', is_enabled: true, priority: 1 },
  { id: 4, user_id: 10, provider_catalog_id: 'xai', api_key: 'sk-xai', is_enabled: false, priority: 0 },
  { id: 5, user_id: 11, provider_catalog_id: 'openai', api_key: 'sk-disabled-user', is_enabled: false },
  { id: 6, user_id: 12, provider_catalog_id: 'openai', api_key: null, is_enabled: true },
  { id: 7, user_id: 13, provider_catalog_id: 'openai', api_key: 'sk-no-models', is_enabled: true },
  { id: 8, user_id: 14, provider_catalog_id: 'openai', api_key: 'sk-mysql-disabled', is_enabled: 0, priority: 'not-a-number' },
]

const MODELS: UserLlmRow[] = [
  { id: 1, user_llm_provider_id: 1, model_catalog_id: 'gpt-4o', is_default: false, is_favorite: true, favorite_order: 2 },
  { id: 2, user_llm_provider_id: 1, model_catalog_id: 'gpt-4o-mini', is_default: true },
  { id: 3, user_llm_provider_id: 2, model_catalog_id: 'claude-sonnet', is_default: false },
  { id: 4, user_llm_provider_id: 3, model_catalog_id: 'llama', is_default: true },
  { id: 5, user_llm_provider_id: 8, model_catalog_id: 'gpt-4o', is_default: true },
]

test.group('BYOK user providers', () => {
  test('default table names and BYOK_TABLES', ({ assert }) => {
    assert.equal(USER_LLM_PROVIDERS_TABLE, 'user_llm_providers')
    assert.equal(USER_LLM_MODELS_TABLE, 'user_llm_models')
    assert.deepEqual(BYOK_TABLES, { providers: 'user_llm_providers', models: 'user_llm_models' })
  })

  test('normalizes snake_case DB rows and camelCase objects', ({ assert }) => {
    const provider = userLlmProviderFromRow({
      id: 1,
      user_id: 2,
      provider_catalog_id: 'openai',
      api_key: 'sk-x',
      is_enabled: false,
      is_default: true,
      priority: 3,
    })
    assert.deepEqual(provider, {
      id: 1,
      userId: 2,
      providerCatalogId: 'openai',
      apiKey: 'sk-x',
      isEnabled: false,
      isDefault: true,
      priority: 3,
      createdAt: null,
      updatedAt: null,
    })
    assert.equal(userLlmProviderFromRow({ id: 'p1', providerCatalogId: 'groq' }).providerCatalogId, 'groq')

    // MySQL/SQLite booleans are 0/1 (or strings); they must not be treated as enabled.
    assert.isFalse(userLlmProviderFromRow({ id: 1, is_enabled: 0 }).isEnabled)
    assert.isFalse(userLlmProviderFromRow({ id: 1, is_enabled: '0' }).isEnabled)
    assert.isTrue(userLlmProviderFromRow({ id: 1, is_enabled: 1 }).isEnabled)
    assert.isTrue(userLlmProviderFromRow({ id: 1, is_enabled: '1' }).isEnabled)
    assert.isTrue(userLlmProviderFromRow({ id: 1 }).isEnabled) // explicit default
    assert.equal(userLlmProviderFromRow({ id: 1, priority: 'not-a-number' }).priority, 0)

    const model = userLlmModelFromRow({
      id: 1,
      user_llm_provider_id: 2,
      model_catalog_id: 'gpt-4o',
      is_favorite: 1,
      favorite_order: 4,
    })
    assert.equal(model.userLlmProviderId, 2)
    assert.equal(model.modelCatalogId, 'gpt-4o')
    assert.isTrue(model.isFavorite)
    assert.equal(model.favoriteOrder, 4)
    assert.isTrue(userLlmModelFromRow({ id: 2, user_llm_provider_id: 2, is_default: '1' }).isDefault)
    assert.isNull(userLlmModelFromRow({ id: 2, user_llm_provider_id: 2, favorite_order: 'x' }).favoriteOrder)
  })

  test('providerApiKey ignores blank keys; providerSecret masks', ({ assert }) => {
    assert.equal(providerApiKey({ apiKey: 'sk-1' }), 'sk-1')
    assert.isUndefined(providerApiKey({ apiKey: '   ' }))
    assert.isUndefined(providerApiKey({ apiKey: null }))
    assert.equal(providerSecret('sk-super-secret'), '[redacted]')
    assert.equal(providerSecret(undefined), '')
  })

  test('serializeUserLlmProvider never leaks the api key', ({ assert }) => {
    const serialized = serializeUserLlmProvider({
      id: 1,
      providerCatalogId: 'openai',
      apiKey: 'sk-super-secret',
      isEnabled: true,
      isDefault: false,
      priority: 0,
    })
    assert.equal(serialized.api_key, '[redacted]')
    assert.notInclude(JSON.stringify(serialized), 'sk-super-secret')

    // A provider without a key serializes it as undefined, not an empty string.
    const noKey = serializeUserLlmProvider({
      id: 2,
      providerCatalogId: 'openai',
      isEnabled: true,
      isDefault: false,
      priority: 0,
    })
    assert.isUndefined(noKey.api_key)
  })

  test('credentialKey is key:<id> and drives breakerKeyFor', ({ assert }) => {
    assert.equal(credentialKey(42), 'key:42')
    assert.equal(
      breakerKeyFor({ providerID: 'openai', modelID: 'gpt-4o', credentialKey: credentialKey(42) }),
      'key:42'
    )
    assert.equal(breakerKeyFor({ providerID: 'openai', modelID: 'gpt-4o' }), 'openai/gpt-4o')
  })
})

test.group('DbLlmConfigService', () => {
  test('reads the user providers and builds the ordered chain with credential keys', async ({ assert }) => {
    const service = new DbLlmConfigService({ db: fakeDb({ user_llm_providers: PROVIDERS, user_llm_models: MODELS }) })
    assert.lengthOf(await service.providersForUser(10), 4)

    const chain = await service.chainForUser(10)
    assert.deepEqual(chain, [
      {
        providerID: 'anthropic',
        modelID: 'claude-sonnet',
        apiKey: 'sk-anthropic',
        credentialKey: 'key:2',
      },
      {
        providerID: 'openai',
        modelID: 'gpt-4o-mini',
        apiKey: 'sk-openai',
        credentialKey: 'key:1',
      },
      {
        providerID: 'openai',
        modelID: 'gpt-4o',
        apiKey: 'sk-openai',
        credentialKey: 'key:1',
      },
    ])
  })

  test('null = no config (env fallback), [] = configured but unusable', async ({ assert }) => {
    const service = new DbLlmConfigService({ db: fakeDb({ user_llm_providers: PROVIDERS, user_llm_models: MODELS }) })
    assert.isNull(await service.chainForUser(999))
    assert.deepEqual(await service.chainForUser(11), []) // only a disabled provider
    assert.deepEqual(await service.chainForUser(12), []) // enabled but no api key
    assert.deepEqual(await service.chainForUser(13), []) // key but no models
    assert.deepEqual(await service.chainForUser(14), []) // is_enabled = 0 (MySQL/SQLite boolean)
  })

  test('accepts a lazy database factory and custom tables', async ({ assert }) => {
    let opened = 0
    const service = new DbLlmConfigService({
      db: async () => {
        opened++
        return fakeDb({ custom_providers: PROVIDERS, custom_models: MODELS })
      },
      providersTable: 'custom_providers',
      modelsTable: 'custom_models',
    })
    assert.deepEqual(await service.chainForUser(11), [])
    assert.equal(opened, 1)
  })

  test('resolveUserModelChain / userModelResolver / selectLlmChainForUser', async ({ assert }) => {
    const db = fakeDb({ user_llm_providers: PROVIDERS, user_llm_models: MODELS })
    const service = new DbLlmConfigService({ db })

    const chain = await resolveUserModelChain(10, { db })
    assert.lengthOf(chain!, 3)

    const resolver = userModelResolver(service)
    assert.lengthOf((await resolver(10))!, 3)
    assert.isNull(await resolver(999))

    assert.deepEqual(await selectLlmChainForUser(999, { db }), null)
    const fallback = [{ providerID: 'openai', modelID: 'gpt-4o' }]
    assert.deepEqual(await selectLlmChainForUser(999, { db, fallback }), fallback)
    assert.lengthOf((await selectLlmChainForUser(10, { db }))!, 3)
    await assert.rejects(
      () => selectLlmChainForUser(12, { db }),
      AiException,
      NO_ENABLED_KEYS_MESSAGE
    )
  })

  test('dbLlmConfigService resolves lucid.db from the app lazily', async ({ assert }) => {
    const db = fakeDb({ user_llm_providers: PROVIDERS, user_llm_models: MODELS })
    const app = { container: { make: async (key: string) => (key === 'lucid.db' ? db : undefined) } }
    const service = await dbLlmConfigService(app)
    assert.instanceOf(service, DbLlmConfigService)
    assert.lengthOf((await service!.chainForUser(10))!, 3)
  })

  test('dbLlmConfigService is a no-op without a Lucid database (or throws when required)', async ({ assert }) => {
    const app = {}
    const resolveDb = async (): Promise<unknown> => {
      throw new Error('@adonisjs/lucid is not installed')
    }
    assert.isUndefined(await dbLlmConfigService(app, { resolveDb }))
    await assert.rejects(() => dbLlmConfigService(app, { resolveDb, required: true }))
  })
})
