import { AI_CONTAINER_KEY, aiContainer, type AiContainer } from '../adonis/index.js'

/**
 * AdonisJS testing reset for the `'ai'` container key.
 *
 * The `'ai'` key is a plain string binding, so it is overridden with `container.bindValue('ai', ...)` and reset with
 * `container.restore('ai')` (+ `container.restoreAll()` fallback when `restore` is unavailable). `container.swap` is
 * class-only in `@adonisjs/fold` and is **never** called on `'ai'`. No `app.env`, no `app.metaFiles`, no
 * `app.errorHandler`; `app.rcFile.metaFiles` is untouched. Works on `@adonisjs/core` `^7.0.0`.
 *
 * Synchronous: restoration is issued before returning so it is safe in `try/finally` (`withFakeAi`) and in Japa
 * `teardown`. For snapshot-based restoration of the original `'ai'` on a real `@adonisjs/fold` container, the
 * `resetAi` / `restoreAi` / `bindAi` exported from `adonis-ai-kit/adonis` are the async superset.
 */

/** The `'ai'` container key. */
export const AI_TESTING_CONTAINER_KEY = AI_CONTAINER_KEY

/** Container surface used here; every method is optional at runtime. */
type ResetContainer = Pick<AiContainer, 'bindValue' | 'restore' | 'restoreAll'>

function containerOf(app: unknown): ResetContainer {
  return aiContainer(app) as ResetContainer
}

function restoreAiBinding(app: unknown): void {
  const container = containerOf(app)
  // Prefer `container.restore('ai')`; fall back to `container.restoreAll()` only when `restore` is unavailable.
  if (typeof container.restore === 'function') {
    try {
      container.restore(AI_CONTAINER_KEY)
      return
    } catch {
      // fall through to restoreAll fallback
    }
  }
  if (typeof container.restoreAll === 'function') {
    try {
      container.restoreAll()
    } catch {
      // ignore containers that reject restoring
    }
  }
}

/**
 * Bind `ai` in the container with `container.bindValue('ai', ai)`. `container.swap` is class-only and is never called
 * on `'ai'`. Restore with `resetAi(app)` / `restoreAi(app)`.
 */
export function bindAi(app: unknown, ai: unknown): void {
  const container = containerOf(app)
  try {
    container.bindValue?.(AI_CONTAINER_KEY, ai)
  } catch {
    // ignore containers that reject unknown keys
  }
}

/**
 * Bind a fake `ai` with `container.bindValue('ai', fake)`. `container.swap` is class-only and is never called on
 * `'ai'`. Restore with `resetAi(app)` / `restoreAi(app)`.
 */
export function bindFakeAi(app: unknown, fake: unknown): void {
  bindAi(app, fake)
}

/** Restore the `'ai'` binding: `container.restore('ai')` + `container.restoreAll()` fallback; never `container.swap`. */
export function restoreAi(app: unknown): void {
  restoreAiBinding(app)
}

/** Reset the `'ai'` binding for a test: `container.restore('ai')` + `container.restoreAll()` fallback. */
export function resetAi(app: unknown): void {
  restoreAiBinding(app)
}
