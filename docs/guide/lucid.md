---
description: "Durable conversations and cost records on Lucid: lazy lucid.db wiring, migrations, connection options, and testing helpers."
---

# Lucid persistence

Keep conversations (and their approval state) in the database instead of memory, using `@adonisjs/lucid`.

`@adonisjs/lucid@^22.0.0` is an **optional peer**: the kit never imports it at module load and every Lucid reference is
lazy. Nothing here is required for `MemoryConversationStore`, and no Lucid sink failure can break `AiManager`. Lucid
binds `lucid.db` (alias of the `@adonisjs/lucid` `Database` from `@adonisjs/lucid/database`); the kit resolves it with
`app.container.make('lucid.db')`, falling back to `@adonisjs/lucid/services/db`.

## The task: durable conversations

```ts
// config/ai.ts
export default defineConfig({
  // ...
  conversations: { durable: true }, // or { store: 'lucid' }
  approvals: { mode: 'resumable', secret: env.get('AI_APPROVAL_SECRET') }, // needs durable
})
```

When `@adonisjs/lucid` is present, `AiProvider` auto-wires a durable `LucidConversationStore` if
`conversations.durable: true` or `conversations.store: 'lucid'`. Otherwise `MemoryConversationStore` is kept
(`conversations.store` unset, `'memory'`, or an explicit `ConversationStore` object). `conversations.connection`,
`conversations.conversationsTable` and `conversations.messagesTable` are passed through.

`LucidConversationStore` is a durable `ConversationStore` (`durable: true`, transactional `expectedVersion`
compare-and-set on `append`, owner-scoping, `ConversationConflictError`, `ConversationNotFoundError`, cursor
pagination). `conversation.owner` is checked on every call. `approvals.mode: 'resumable'` **requires a durable store**
(`LucidConversationStore.durable === true`, or `approvals.allowVolatileStore` for tests/dev).

### Migrations

`stubs/migrations/create_ai_conversations_tables.stub` creates `ai_conversations` + `ai_conversation_messages`
(`BaseSchema`, `@adonisjs/lucid/schema`). Publish and run:

```bash
node ace ai:migrate        # scaffolds if missing + invokes @adonisjs/lucid migration:run
node ace migration:run     # @adonisjs/lucid
```

Keep `MemoryConversationStore` if you do not want persistence.

## Constructing the store yourself

```ts
import { lucidConversationStore, lucidConversationStoreFromContainer, LucidConversationStore } from 'adonis-ai-kit/lucid'

// app-level factory: app.container.make('lucid.db') -> @adonisjs/lucid/services/db
const store = await lucidConversationStore(app, { connection: 'pg' })

const store2 = await lucidConversationStoreFromContainer(app.container, {
  conversationsTable: 'ai_conversations',
})

// explicit Database
import db from '@adonisjs/lucid/services/db'
const store3 = new LucidConversationStore(db, { connection, conversationsTable, messagesTable })
```

A clear `LucidUnavailableError` is thrown when `@adonisjs/lucid` is missing or no `lucid.db` can be resolved.

## Details

### `container.resolving('lucid.db', ...)`

`lucidResolving(app, cb)` (`containerResolving(app, 'lucid.db', cb)`) adds an additive
`container.resolving('lucid.db', ...)` hook; it never replaces the binding.
`registerLucidResolvingTestHooks(app)` adds no-op `lucid.db` + `testUtils` hooks.

### Testing

`@adonisjs/lucid` `DatabaseTestUtils` is optional: `lucidDatabaseTestUtils(app, connectionName?)` resolves
`testUtils.db` (registered by `@adonisjs/lucid` via `container.resolving('testUtils', ...)`), else a
`DatabaseTestUtils` export, else `undefined`; it never throws. `app.usingVineJS` + `@adonisjs/lucid`
`unique`/`exists` (VineJS database rules registered by `@adonisjs/lucid`) are left intact, and
`lucidUsingVineJS(app)` reports it. See [Testing](/guide/testing).

### Unchanged contracts

`approvals.mode`, `approvals.secret`, `approvalSecret`, `ApprovalSecret`, `approvals.allowVolatileStore`,
`approvals.ttlMs`, `ConversationStore`, `ConversationConflictError`, `conversationStoreContract` and
`conversation.owner` are unchanged.
