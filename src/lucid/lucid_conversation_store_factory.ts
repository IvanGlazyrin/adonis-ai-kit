import type { Database } from '@adonisjs/lucid/database'
import { LucidConversationStore, type LucidConversationStoreOptions } from './conversation_store.js'
import { resolveLucidDatabase, LucidUnavailableError } from './lucid_resolving.js'

/**
 * Construct a durable {@link LucidConversationStore} from an AdonisJS app or container.
 *
 * Resolution order for the Lucid `Database`:
 * 1. `app.container.make('lucid.db')` (`app` itself may be the container).
 * 2. `await import('@adonisjs/lucid/services/db')` (default export `db`).
 *
 * `@adonisjs/lucid` is an **optional peer**; when it is missing (or no `lucid.db` binding exists and the service
 * cannot be loaded) a clear {@link LucidUnavailableError} is thrown. `opts` maps to {@link LucidConversationStoreOptions}
 * (`connection`, `conversationsTable`, `messagesTable`).
 */
export async function lucidConversationStore(
  app: unknown,
  opts: LucidConversationStoreOptions = {}
): Promise<LucidConversationStore> {
  const db = await resolveLucidDatabase(app)
  return new LucidConversationStore(db, opts)
}

/**
 * Construct a durable {@link LucidConversationStore} from a raw AdonisJS container (not a full app).
 * Resolves `lucid.db`, falling back to `@adonisjs/lucid/services/db`. `@adonisjs/lucid` is an optional peer.
 */
export async function lucidConversationStoreFromContainer(
  container: unknown,
  opts: LucidConversationStoreOptions = {}
): Promise<LucidConversationStore> {
  const db = await resolveLucidDatabase(container)
  return new LucidConversationStore(db, opts)
}

export { LucidUnavailableError }
export type { Database, LucidConversationStoreOptions }
