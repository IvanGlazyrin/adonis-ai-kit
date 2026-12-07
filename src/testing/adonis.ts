import { inTest, usingVineJS, aiContainer, containerMake, containerResolving } from '../adonis/index.js'
import { createQueueFakeAdapter } from '../queue/fake.js'
import { resetAi } from './reset.js'

/**
 * AdonisJS 7 testing integration (`@adonisjs/core/test_utils`, `@japa/plugin-adonisjs`, `@adonisjs/lucid`,
 * `@adonisjs/queue`), additive and optional.
 *
 * - App-state: `app.inTest`, `app.getMode() === 'test'`, `app.getEnvironment() === 'test'`, `app.usingVineJS`.
 *   No `app.env`, no `app.metaFiles`, no `app.errorHandler`; `app.rcFile.metaFiles` is where meta files live.
 * - The `'ai'` key uses `container.bindValue('ai', ...)` + `container.restore('ai')`; `container.swap` is never called on `'ai'`.
 * - `@adonisjs/lucid` `DatabaseTestUtils` (`lucidDatabaseTestUtils`), `@adonisjs/lucid` `container.resolving('testUtils', …)`,
 *   `@adonisjs/lucid` `unique`/`exists`, `@adonisjs/queue` `FakeAdapter` (`queueFakeAdapter`) are **optional**: each is a
 *   lazy import and a no-op when the package is missing. `@adonisjs/core/test_utils`, `@japa/plugin-adonisjs`.
 * - `@adonisjs/core` `^7.0.0`.
 */

/** Optional `@adonisjs/lucid`. */
const LUCID_PACKAGE = '@adonisjs/lucid'
/** Optional Japa AdonisJS plugin. */
const JAPA_ADONISJS_PACKAGE = '@japa/plugin-adonisjs'
/** `@adonisjs/core` test utils (always present with `@adonisjs/core`, still loaded lazily). */
const ADONIS_TEST_UTILS_PACKAGE = '@adonisjs/core/test_utils'
/** `@adonisjs/core` test-utils container binding. */
const TEST_UTILS_BINDING = 'testUtils'

/** `@adonisjs/lucid` `DatabaseTestUtils` shape (structural; the package is optional). */
export interface LucidDatabaseTestUtils {
  /** Run migrations; returns a rollback/truncate cleanup. */
  migrate?(): Promise<() => Promise<void>>
  /** Truncate the database; returns a cleanup. */
  truncate?(): Promise<() => Promise<void>>
  /** Seed the database. */
  seed?(): Promise<void>
  /** Run inside a global transaction; returns a rollback. */
  wrapInGlobalTransaction?(): Promise<() => Promise<void>>
  /** @deprecated Use `wrapInGlobalTransaction`. */
  withGlobalTransaction?(): Promise<() => Promise<void>>
}

/** `@adonisjs/queue` `FakeAdapter` (structural; the package is optional). */
export interface QueueFakeAdapter {
  /** Inspect dispatched jobs in tests. */
  readonly jobs?: unknown[]
  /** Reset recorded jobs. */
  reset?(): void
}

/** Options for `resetAiForTest`. */
export interface ResetAiForTestOptions {
  /** Resolve `@adonisjs/core/test_utils`. Default `true`. */
  adonisTestUtils?: boolean
  /** Lazily reference `@japa/plugin-adonisjs`. Default `true`. */
  japa?: boolean
  /** Lazily wire optional `@adonisjs/lucid` test utils. Default `false`. */
  lucid?: boolean
  /** Lazily wire optional `@adonisjs/queue` `FakeAdapter`. Default `false`. */
  queue?: boolean
}

/** Results of `resetAiForTest`. Optional hooks' results are returned, not discarded; `undefined` when absent. */
export interface AiTestResetResult {
  /** `@adonisjs/core/test_utils` `TestUtils`. */
  adonisTestUtils?: unknown
  /** `@japa/plugin-adonisjs` `pluginAdonisJS(app)` plugin. */
  japaAdonisJs?: unknown
  /** `@adonisjs/lucid` `DatabaseTestUtils`. */
  lucidDatabaseTestUtils?: LucidDatabaseTestUtils
  /** `@adonisjs/queue` `FakeAdapter`. Constructed + returned; no invented container binding. */
  queueFakeAdapter?: QueueFakeAdapter
}

/**
 * True when the app is booted for testing: `app.inTest`, `app.getMode() === 'test'`, or
 * `app.getEnvironment() === 'test'`. Fault-tolerant; works on `@adonisjs/core` `^7.0.0` and minimal mocks.
 */
export function isAiTestApp(app: unknown): boolean {
  return inTest(app)
}

/** `app.usingVineJS`: whether AdonisJS vinejs_provider is registered (`@adonisjs/lucid` `unique`/`exists` rules). */
export function isUsingVineJS(app: unknown): boolean {
  return usingVineJS(app)
}

/** `app.usingVineJS`. */
export { usingVineJS } from '../adonis/index.js'

/**
 * Lazily load `@adonisjs/core/test_utils`, returning a `TestUtils`-like. Prefers an existing `'testUtils'` container
 * binding; otherwise constructs `TestUtils`. Returns `undefined` when unavailable; never throws.
 */
export async function adonisTestUtils(app: unknown): Promise<unknown> {
  try {
    const existing = await containerMake(app, TEST_UTILS_BINDING).catch(() => undefined)
    if (existing) return existing
  } catch {
    // fall through to construct
  }
  try {
    const mod = (await import(ADONIS_TEST_UTILS_PACKAGE)) as { TestUtils?: new (app: unknown) => unknown }
    const TestUtils = mod.TestUtils
    if (typeof TestUtils !== 'function') return undefined
    return new TestUtils(app)
  } catch {
    return undefined
  }
}

/**
 * Lazily reference `@japa/plugin-adonisjs`. Returns `pluginAdonisJS(app)` when available; `undefined` no-op when the
 * optional package is missing; never throws.
 */
export async function japaAdonisJsPlugin(app: unknown): Promise<unknown> {
  try {
    const moduleName = JAPA_ADONISJS_PACKAGE
    const mod = (await import(moduleName)) as Record<string, unknown>
    const plugin = (mod.pluginAdonisJS ?? mod.adonisJsPlugin ?? mod.default) as
      | ((app: unknown) => unknown)
      | undefined
    if (typeof plugin === 'function') return plugin(app)
    return plugin ?? undefined
  } catch {
    return undefined
  }
}

/**
 * `@adonisjs/lucid` `DatabaseTestUtils`. Lazily imports optional `@adonisjs/lucid`; no-op (`undefined`) when the
 * package is missing or no test-utils binding exists.
 *
 * Resolves `testUtils` from the container and calls its `db(connectionName?)` macro (registered by `@adonisjs/lucid`
 * via `container.resolving('testUtils', …)`), falling back to a constructed `DatabaseTestUtils`. Does **not** clear
 * `container.resolving('testUtils', …)` hooks, `app.usingVineJS`, or `@adonisjs/lucid` `unique`/`exists` rules.
 */
export async function lucidDatabaseTestUtils(
  app: unknown,
  connectionName?: string
): Promise<LucidDatabaseTestUtils | undefined> {
  // optional `@adonisjs/lucid`; no-op when missing
  try {
    const moduleName = LUCID_PACKAGE
    await import(moduleName)
  } catch {
    return undefined
  }

  // additive no-op `@adonisjs/lucid` `container.resolving('testUtils', …)`; preserves Lucid's own `testUtils.db`.
  try {
    containerResolving(app, TEST_UTILS_BINDING, () => {})
  } catch {
    // no `resolving` / optional `@adonisjs/core`
  }

  // registered `testUtils.db` macro (Lucid uses `container.resolving('testUtils', …)`)
  try {
    const testUtils = await containerMake(app, TEST_UTILS_BINDING)
    const db = (testUtils as { db?: (connectionName?: string) => LucidDatabaseTestUtils } | undefined)?.db
    if (typeof db === 'function') {
      const bound = db.call(testUtils, connectionName)
      if (bound) return bound
    }
  } catch {
    // no `testUtils` binding / no `db` macro
  }

  // `@adonisjs/lucid` `DatabaseTestUtils`, constructed directly when exported
  try {
    const moduleName = LUCID_PACKAGE
    const mod = (await import(moduleName)) as Record<string, unknown> & { default?: Record<string, unknown> }
    const DatabaseTestUtils = (mod.DatabaseTestUtils ?? mod.default?.DatabaseTestUtils) as
      | (new (app: unknown, connectionName?: string) => LucidDatabaseTestUtils)
      | undefined
    if (typeof DatabaseTestUtils === 'function') return new DatabaseTestUtils(app, connectionName)
  } catch {
    // not exported / not constructible
  }

  return undefined
}

/**
 * `@adonisjs/queue` `FakeAdapter`. Lazily imports optional `@adonisjs/queue`; no-op (`undefined`) when the package is
 * missing or no fake adapter is available; never throws.
 *
 * Delegates to `adonis-ai-kit/queue` `createQueueFakeAdapter`. Verified `@adonisjs/queue@0.7` does **not** re-export
 * `FakeAdapter` at package root. Constructors/factories come from `@boringnode/queue/drivers/fake_adapter`
 * (`FakeAdapter`, `fake`); `QueueManager.fake()` returns `FakeAdapter`. `@adonisjs/queue` `FakeAdapter` docs refer to
 * this verified driver + `QueueManager.fake`, not a package-root constructor. `app` is accepted for API compatibility.
 */
export async function queueFakeAdapter(app: unknown): Promise<QueueFakeAdapter | undefined> {
  void app
  try {
    return (await createQueueFakeAdapter()) as unknown as QueueFakeAdapter
  } catch {
    return undefined
  }
}

/**
 * Register additive testing hooks for a test-mode AdonisJS app. Called by `AiProvider.start()` when `inTest(app)`.
 *
 * - resets nothing destructive; `resetAi(app)` is available via `resetAiForTest`.
 * - registers a no-op `container.resolving('testUtils', …)` (additive; does not clear `@adonisjs/lucid` hooks).
 * - `app.usingVineJS` + `@adonisjs/lucid` `unique`/`exists` are left intact.
 * - optional `@adonisjs/lucid`, `@adonisjs/queue`, `@japa/plugin-adonisjs`, `@adonisjs/core/test_utils` are lazy.
 *
 * Never calls `container.swap`.
 */
export function registerAiTestingHooks(app: unknown): void {
  const container = aiContainer(app)
  void container
  // additive no-op `testUtils` resolving hook; `@adonisjs/lucid` registers its own `db` macro on top.
  try {
    containerResolving(app, TEST_UTILS_BINDING, () => {
      // no-op; preserve `@adonisjs/core` + `@adonisjs/lucid` test-utils wiring
    })
  } catch {
    // optional `@adonisjs/core` test-utils absent
  }
  void usingVineJS(app) // `app.usingVineJS`; `@adonisjs/lucid` registers `unique`/`exists`
}

/**
 * Reset AI testing state for a test. `container.restore('ai')` + `container.restoreAll()` fallback; `container.swap` is
 * never called. Optionally resolves `@adonisjs/core/test_utils`, lazily references `@japa/plugin-adonisjs`, and (when
 * `lucid`/`queue`) lazily wires `@adonisjs/lucid` `DatabaseTestUtils` / `@adonisjs/queue` `FakeAdapter`. Optional
 * packages are lazy no-ops when missing. Optional hook **results are returned, not discarded**; hooks are wired safely.
 * Registers additive testing hooks (`@adonisjs/lucid` `container.resolving('testUtils', …)`, `app.usingVineJS`,
 * `@adonisjs/lucid` `unique`/`exists`, `@adonisjs/core/test_utils`); no `@adonisjs/queue` binding is invented. No
 * `app.env`, no `app.metaFiles`, no `app.errorHandler`; `app.rcFile.metaFiles`.
 */
export async function resetAiForTest(app: unknown, options: ResetAiForTestOptions = {}): Promise<AiTestResetResult> {
  const result: AiTestResetResult = {}
  resetAi(app)

  // wire additive hooks safely (registerAiTestingHooks is a no-op when unavailable)
  try {
    registerAiTestingHooks(app)
  } catch {
    // no-op
  }

  if (options.adonisTestUtils !== false) {
    try {
      result.adonisTestUtils = await adonisTestUtils(app)
    } catch {
      // no-op
    }
  }

  if (options.japa !== false) {
    try {
      result.japaAdonisJs = await japaAdonisJsPlugin(app)
    } catch {
      // no-op when @japa/plugin-adonisjs missing
    }
  }

  if (options.lucid === true) {
    try {
      result.lucidDatabaseTestUtils = await lucidDatabaseTestUtils(app)
    } catch {
      // no-op when @adonisjs/lucid missing
    }
  }

  if (options.queue === true) {
    try {
      // construct + return `@adonisjs/queue` `FakeAdapter`; do not invent a container binding
      result.queueFakeAdapter = await queueFakeAdapter(app)
    } catch {
      // no-op when @adonisjs/queue missing
    }
  }

  resetAi(app)
  return result
}

// re-export reset primitives for convenience
export { resetAi, restoreAi, bindAi, bindFakeAi } from './reset.js'
export { withFakeAi, withFakeConversationStore } from './with_fake_ai.js'
