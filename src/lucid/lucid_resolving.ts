import type { Database } from '@adonisjs/lucid/database'
import { aiContainer, containerHasBinding, containerMake, containerResolving, type ContainerKey } from '../adonis/index.js'
import { AiException } from '../errors.js'

/** Optional peer package. */
export const LUCID_PACKAGE = '@adonisjs/lucid'
/** AdonisJS Lucid database service module. */
export const LUCID_DB_SERVICE = '@adonisjs/lucid/services/db'
/** AdonisJS container binding key for the Lucid `Database`. */
export const LUCID_DB_BINDING = 'lucid.db'
/** AdonisJS core test-utils binding (`@adonisjs/lucid` registers a `db` macro on it via `container.resolving`). */
export const TEST_UTILS_BINDING = 'testUtils'

/** Thrown when `@adonisjs/lucid` is not installed or no `lucid.db` can be resolved. */
export class LucidUnavailableError extends AiException {
  constructor(message: string, cause?: unknown) {
    super(message, 'E_AI_LUCID_UNAVAILABLE', cause)
    this.name = 'LucidUnavailableError'
  }
}

/** Callback registered with `container.resolving('lucid.db', ...)`. */
export interface LucidResolvingCallback {
  (db: unknown, resolver: unknown): unknown | Promise<unknown>
}

/**
 * Register an additive `container.resolving('lucid.db', callback)` hook. `@adonisjs/lucid` binds `lucid.db`
 * (alias of `Database`); this never replaces the binding. No-op when the container has no `resolving`.
 */
export function lucidResolving(app: unknown, callback: LucidResolvingCallback): void {
  containerResolving(app, LUCID_DB_BINDING as ContainerKey, callback)
}

/** Alias of {@link lucidResolving}. */
export function registerLucidResolving(app: unknown, callback: LucidResolvingCallback): void {
  lucidResolving(app, callback)
}

/** `true` when `lucid.db` is bound or `@adonisjs/lucid` can be imported. Never throws. */
export async function lucidAvailable(app: unknown): Promise<boolean> {
  if (containerHasBinding(app, LUCID_DB_BINDING as ContainerKey)) return true
  // A bound value may not be visible via `hasBinding`; try resolving it.
  try {
    const container = aiContainer(app)
    if (typeof container.make === 'function') {
      const db = await container.make(LUCID_DB_BINDING as ContainerKey)
      if (db) return true
    }
  } catch {
    // not bound / not resolvable
  }
  try {
    await import(LUCID_PACKAGE)
    return true
  } catch {
    return false
  }
}

/**
 * Resolve the Lucid `Database`. First `app.container.make('lucid.db')` (or `container.make` when `app` is the
 * container), then `@adonisjs/lucid/services/db`. Throws {@link LucidUnavailableError} when `@adonisjs/lucid` is
 * missing or no database can be resolved.
 */
export async function resolveLucidDatabase(app: unknown): Promise<Database> {
  // 1. container binding `lucid.db`
  try {
    const db = await containerMake<Database>(app, LUCID_DB_BINDING as ContainerKey)
    if (db) return db
  } catch {
    // no binding / not resolvable; fall through to the service module
  }

  // 2. `@adonisjs/lucid/services/db`
  let serviceErr: unknown
  try {
    const mod = (await import(LUCID_DB_SERVICE)) as { default?: Database } & Record<string, unknown>
    const db = (mod.default ?? (mod as unknown as Database)) as Database | undefined
    if (db) return db
  } catch (err) {
    serviceErr = err
  }

  // Clear error if `@adonisjs/lucid` is missing entirely.
  let packageMissing = false
  try {
    await import(LUCID_PACKAGE)
  } catch {
    packageMissing = true
  }

  throw new LucidUnavailableError(
    packageMissing
      ? `${LUCID_PACKAGE} is required for a durable conversation store; install it (\`npm install ${LUCID_PACKAGE}\`).`
      : `Could not resolve a Lucid database ("${LUCID_DB_BINDING}"); is @adonisjs/lucid registered and booted?`,
    serviceErr
  )
}

/**
 * `@adonisjs/lucid` `DatabaseTestUtils`. Optional testing hook. Resolves `testUtils.db` (registered by
 * `@adonisjs/lucid` via `container.resolving('testUtils', ...)`), then a `DatabaseTestUtils` export, then
 * `undefined`. Never throws; `app.usingVineJS` + `@adonisjs/lucid` `unique`/`exists` are left intact.
 */
export async function lucidDatabaseTestUtils(app: unknown, connectionName?: string): Promise<unknown> {
  try {
    await import(LUCID_PACKAGE)
  } catch {
    return undefined
  }
  // additive no-op `container.resolving('testUtils', ...)`; preserve Lucid's own wiring
  try {
    containerResolving(app, TEST_UTILS_BINDING as ContainerKey, () => {})
  } catch {
    // no `resolving`
  }
  try {
    const testUtils = await containerMake(app, TEST_UTILS_BINDING as ContainerKey)
    const db = (testUtils as { db?: (connectionName?: string) => unknown } | undefined)?.db
    if (typeof db === 'function') {
      const bound = db.call(testUtils, connectionName)
      if (bound) return bound
    }
  } catch {
    // no `testUtils` / no `db` macro
  }
  try {
    const mod = (await import(LUCID_PACKAGE)) as Record<string, unknown> & { default?: Record<string, unknown> }
    const DatabaseTestUtils = (mod.DatabaseTestUtils ?? mod.default?.DatabaseTestUtils) as
      | (new (app: unknown, connectionName?: string) => unknown)
      | undefined
    if (typeof DatabaseTestUtils === 'function') return new DatabaseTestUtils(app, connectionName)
  } catch {
    // not exported / not constructible
  }
  return undefined
}

/**
 * Register additive testing hooks: `container.resolving('lucid.db', ...)` (no-op) + `container.resolving('testUtils',
 * ...)`. `app.usingVineJS` + `@adonisjs/lucid` `unique`/`exists` are left intact. Optional & no-op when unavailable.
 */
export function registerLucidResolvingTestHooks(app: unknown): void {
  lucidResolving(app, () => {})
  try {
    containerResolving(app, TEST_UTILS_BINDING as ContainerKey, () => {})
  } catch {
    // optional
  }
}

/** `app.usingVineJS`: whether `@adonisjs/lucid` can register `unique`/`exists`. */
export function lucidUsingVineJS(app: unknown): boolean {
  return (app as { usingVineJS?: boolean } | null | undefined)?.usingVineJS === true
}

/** Shape read by {@link wireLucidConversations}. */
export interface LucidConversationsShape {
  store?: unknown
  durable?: boolean
  connection?: string
  conversationsTable?: string
  messagesTable?: string
}

/**
 * Auto-wire `AiConfig.conversations` when `@adonisjs/lucid` is present. Returns a shallow copy; input not mutated.
 *
 * - `conversations.store` already a `ConversationStore` object: returned unchanged.
 * - `conversations.store === 'lucid'`: builds a durable `LucidConversationStore` (resolving `lucid.db`, else
 *   `@adonisjs/lucid/services/db`); throws `LucidUnavailableError` when no Lucid database can be resolved.
 * - `conversations.durable === true` (and no explicit store): when Lucid can resolve a database, auto-wires
 *   `LucidConversationStore`; otherwise keeps `MemoryConversationStore`.
 * - otherwise: `MemoryConversationStore` default; `'memory'` explicit.
 */
export async function wireLucidConversations<C extends { conversations?: LucidConversationsShape }>(
  app: unknown,
  config: C
): Promise<C> {
  const conv = config.conversations
  if (!conv) return config
  const store = conv.store
  // explicit `ConversationStore` object wins
  if (store !== undefined && store !== null && typeof store !== 'string') return config
  if (store === 'memory') return config
  const wantsLucid = conv.durable === true || store === 'lucid'
  if (!wantsLucid) return config
  if (!(await lucidAvailable(app))) {
    if (store === 'lucid') {
      throw new LucidUnavailableError(
        `conversations.store 'lucid' requires @adonisjs/lucid; install it and register @adonisjs/lucid.`
      )
    }
    return config // `durable` requested; auto-wire only when Lucid can resolve a database
  }
  let db: Database
  try {
    db = await resolveLucidDatabase(app)
  } catch (err) {
    if (store === 'lucid') throw err
    return config
  }
  const { LucidConversationStore } = await import('./conversation_store.js')
  const lucidStore = new LucidConversationStore(db, {
    connection: conv.connection,
    conversationsTable: conv.conversationsTable,
    messagesTable: conv.messagesTable,
  })
  return {
    ...config,
    conversations: {
      ...conv,
      store: lucidStore,
      durable: true,
    },
  }
}
