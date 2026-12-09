/**
 * AdonisJS testing reset for the `'ai'` container key.
 *
 * This module is a thin re-export of the single snapshot-aware implementation in
 * `adonis-ai-kit/adonis` (`src/adonis/container.ts`): `bindAi` snapshots the original `'ai'`
 * binding before `container.bindValue('ai', ...)`, and `restoreAi` / `resetAi` call
 * `container.restore('ai')` (`container.restoreAll()` only as a fallback) and re-bind the snapshotted original.
 * `container.swap` is class-only in `@adonisjs/fold` and is **never** called on `'ai'`.
 *
 * `@adonisjs/fold` limitation: `bindValue` adds a `#bindingValues` entry and
 * `restore`/`restoreAll` only clear `#swaps`; there is no public unbind. The original value is
 * re-bound, so `make('ai')` returns it again, but a binding added where none existed cannot be
 * removed programmatically. Prefer `withFakeAi` / `withFakeConversationStore`, which restore in
 * `finally`.
 *
 * Async: `bindAi`, `restoreAi` and `resetAi` return promises. No `app.env`, no `app.metaFiles`,
 * no `app.errorHandler`; `app.rcFile.metaFiles` is untouched. Works on `@adonisjs/core` `^7.0.0`.
 */
export { AI_CONTAINER_KEY as AI_TESTING_CONTAINER_KEY, bindAi, restoreAi, resetAi } from '../adonis/container.js'

/**
 * Bind a fake `ai` with `container.bindValue('ai', fake)` (same snapshot-aware implementation as
 * `bindAi`). Restore with `resetAi(app)` / `restoreAi(app)`.
 */
export { bindAi as bindFakeAi } from '../adonis/container.js'
