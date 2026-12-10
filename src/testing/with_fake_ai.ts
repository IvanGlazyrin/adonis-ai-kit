import type { ConversationStore } from '../conversations/types.js'
import { bindFakeAi, resetAi } from './reset.js'

/** Key of the conversation store inside `config.ai`. */
export const CONVERSATION_STORE_CONFIG_KEY = 'ai.conversations.store'

/** Minimal `app.config` surface for scoped conversation-store injection. */
interface ConfigLike {
  has?(key: string): boolean
  get?(key: string, defaultValue?: unknown): unknown
  set?(key: string, value: unknown): void
  /** `@adonisjs/config` `all()`; the in-memory tree, used to truly unset a key. */
  all?(): Record<string, unknown>
}

/** Snapshot `{ hadStore, previous }` together; `hadStore` is not just `config.has`. */
interface ConfigSnapshot {
  hadStore: boolean
  previous: unknown
}

function configOf(app: unknown): ConfigLike | undefined {
  const config = (app as { config?: ConfigLike } | null | undefined)?.config
  return config && typeof config === 'object' ? config : undefined
}

function snapshotConfig(config: ConfigLike | undefined, key: string): ConfigSnapshot {
  let previous: unknown
  try {
    previous = config?.get ? config.get(key) : undefined
  } catch {
    previous = undefined
  }
  // `hadStore` is true if `config.has(key)` OR `config.get(key)` yields a value; not just `config.has`.
  let hadStore = previous !== undefined
  if (typeof config?.has === 'function') {
    try {
      hadStore = Boolean(config.has(key)) || hadStore
    } catch {
      // keep hadStore from `previous`
    }
  }
  return { hadStore, previous }
}

/** Restore `previous` when `hadStore`; otherwise clear/unset the key. */
function restoreConfig(config: ConfigLike | undefined, key: string, snapshot: ConfigSnapshot): void {
  try {
    if (snapshot.hadStore) config?.set?.(key, snapshot.previous)
    else clearConfigKey(config, key)
  } catch {
    // ignore configs that reject writes
  }
}

/** Clear a config key; `set(key, undefined)` plus best-effort `delete` on `@adonisjs/config` `all()`. */
function clearConfigKey(config: ConfigLike | undefined, key: string): void {
  try {
    config?.set?.(key, undefined)
  } catch {
    // ignore
  }
  try {
    const root = config?.all ? config.all() : undefined
    if (root && typeof root === 'object') unsetKey(root, key)
  } catch {
    // ignore
  }
}

function unsetKey(root: Record<string, unknown>, key: string): void {
  const parts = key.split('.')
  let current: unknown = root
  for (let i = 0; i < parts.length - 1; i++) {
    if (current && typeof current === 'object') current = (current as Record<string, unknown>)[parts[i]]
    else return
  }
  if (current && typeof current === 'object') {
    try {
      delete (current as Record<string, unknown>)[parts[parts.length - 1]]
    } catch {
      // ignore
    }
  }
}

/**
 * Bind `fake` as the `'ai'` container key (`container.bindValue('ai', fake)`), run `fn`, and restore in `finally`.
 *
 * `container.swap` is class-only in `@adonisjs/fold` and is never called on `'ai'`. Restoration is the
 * snapshot-aware `resetAi`: `container.restore('ai')` (`container.restoreAll()` only as a fallback), then the original value is
 * re-bound when one was captured. No `app.env`, no `app.metaFiles`, no `app.errorHandler`. Works on
 * `@adonisjs/core` `^7.0.0`, inside `@adonisjs/core/test_utils` / `@japa/plugin-adonisjs`.
 */
export async function withFakeAi<T>(
  app: unknown,
  fake: unknown,
  fn: (fake: unknown) => T | Promise<T>
): Promise<T> {
  await bindFakeAi(app, fake) // snapshots the original `'ai'` before overriding it
  try {
    return await fn(fake)
  } finally {
    await resetAi(app) // container.restore('ai') (restoreAll fallback) + original snapshot
  }
}

/**
 * Temporarily use `store` as `config.ai.conversations.store`, run `fn`, restore in `finally`.
 *
 * Call it **before** the `'ai'` manager is first resolved: `@adonisjs/fold` caches the `'ai'` singleton and has
 * no public API to rebuild it, so an already-resolved manager keeps its original store. It deliberately does not
 * reset `'ai'`: `resetAi` would pop the snapshot of an enclosing `withFakeAi` and leave that callback running
 * against the original manager.
 *
 * `container.swap` is never called. The `conversationStoreContract` suite still applies to `store`.
 * No `app.env` / `app.metaFiles` / `app.errorHandler`.
 */
export async function withFakeConversationStore<T>(
  app: unknown,
  store: ConversationStore,
  fn: (store: ConversationStore) => T | Promise<T>
): Promise<T> {
  const config = configOf(app)
  const snapshot = snapshotConfig(config, CONVERSATION_STORE_CONFIG_KEY) // { hadStore, previous } together

  try {
    config?.set?.(CONVERSATION_STORE_CONFIG_KEY, store)
    return await fn(store)
  } finally {
    // restore `previous` when `hadStore`; otherwise clear/unset the key
    restoreConfig(config, CONVERSATION_STORE_CONFIG_KEY, snapshot)
  }
}
