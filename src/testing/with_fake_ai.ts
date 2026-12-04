import type { ConversationStore } from '../conversations/types.js'
import { AI_CONTAINER_KEY, aiContainer } from '../adonis/index.js'
import { bindFakeAi, resetAi } from './reset.js'

/** Capture the original `'ai'` before overriding, so `withFakeAi` can rebind it on `@adonisjs/fold`. */
async function captureOriginalAi(app: unknown): Promise<{ ok: boolean; value?: unknown }> {
  const container = aiContainer(app)
  if (typeof container.hasBinding === 'function') {
    try {
      if (!container.hasBinding(AI_CONTAINER_KEY)) return { ok: false }
    } catch {
      return { ok: false }
    }
  }
  if (typeof container.make !== 'function') return { ok: false }
  try {
    const value = await container.make(AI_CONTAINER_KEY)
    return { ok: true, value }
  } catch {
    return { ok: false }
  }
}

/** Key of the conversation store inside `config.ai`. */
export const CONVERSATION_STORE_CONFIG_KEY = 'ai.conversations.store'

/** Minimal `app.config` surface for scoped conversation-store injection. */
interface ConfigLike {
  has?(key: string): boolean
  get?(key: string, defaultValue?: unknown): unknown
  set?(key: string, value: unknown): void
}

function configOf(app: unknown): ConfigLike | undefined {
  const config = (app as { config?: ConfigLike } | null | undefined)?.config
  return config && typeof config === 'object' ? config : undefined
}

/**
 * Bind `fake` as the `'ai'` container key (`container.bindValue('ai', fake)`), run `fn`, and restore in `finally`.
 *
 * `container.swap` is class-only in `@adonisjs/fold` and is never called on `'ai'`. Restoration uses
 * `container.restore('ai')` + `container.restoreAll()` fallback. No `app.env`, no `app.metaFiles`, no
 * `app.errorHandler`. Works on `@adonisjs/core` `^7.0.0`, inside `@adonisjs/core/test_utils` / `@japa/plugin-adonisjs`.
 */
export async function withFakeAi<T>(
  app: unknown,
  fake: unknown,
  fn: (fake: unknown) => T | Promise<T>
): Promise<T> {
  const original = await captureOriginalAi(app) // before binding, so restoration on @adonisjs/fold works
  const container = aiContainer(app)
  bindFakeAi(app, fake)
  try {
    return await fn(fake)
  } finally {
    resetAi(app) // container.restore('ai') + container.restoreAll() fallback
    if (original.ok) {
      // real @adonisjs/fold: restore() clears swaps; rebind the original value (no public unbind)
      try {
        container.bindValue?.(AI_CONTAINER_KEY, original.value)
      } catch {
        // ignore containers that reject restoring
      }
    }
  }
}

/**
 * Temporarily use `store` as `config.ai.conversations.store`, run `fn`, restore in `finally`, and reset the `'ai'`
 * binding so it rebuilds with the original store. `container.swap` is never called. The `conversationStoreContract`
 * suite still applies to `store`. No `app.env` / `app.metaFiles` / `app.errorHandler`.
 */
export async function withFakeConversationStore<T>(
  app: unknown,
  store: ConversationStore,
  fn: (store: ConversationStore) => T | Promise<T>
): Promise<T> {
  const config = configOf(app)
  const hadStore = config?.has ? Boolean(config.has(CONVERSATION_STORE_CONFIG_KEY)) : false
  let previous: unknown
  try {
    previous = config?.get ? config.get(CONVERSATION_STORE_CONFIG_KEY) : undefined
  } catch {
    previous = undefined
  }

  try {
    config?.set?.(CONVERSATION_STORE_CONFIG_KEY, store)
    resetAi(app) // clear any built `'ai'` so it rebuilds with the fake store
    return await fn(store)
  } finally {
    // restore the original `config.ai.conversations.store`
    try {
      if (hadStore) config?.set?.(CONVERSATION_STORE_CONFIG_KEY, previous)
      else config?.set?.(CONVERSATION_STORE_CONFIG_KEY, undefined)
    } catch {
      // ignore configs that reject writes
    }
    resetAi(app)
  }
}
