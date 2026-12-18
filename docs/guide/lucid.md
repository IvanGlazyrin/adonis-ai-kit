---
description: "Durable conversations and cost records on Lucid: lazy lucid.db wiring, migrations, connection options, and testing helpers."
---

# Lucid persistence

`@adonisjs/lucid` is an **optional peer** (`@adonisjs/lucid` `^22.0.0`). The kit never imports it at module load;
every Lucid reference is lazy. Nothing here is required for `MemoryConversationStore`, and no Lucid sink failure can
break `AiManager`.

Install Lucid and register `@adonisjs/lucid` (`@adonisjs/lucid/commands` for `migration:run`). Lucid binds
`lucid.db` (alias of `@adonisjs/lucid` `Database`, from `@adonisjs/lucid/database`). Resolution is
`app.container.make('lucid.db')`, falling back to `@adonisjs/lucid/services/db`. `@adonisjs/lucid/schema`
`BaseSchema`, `@adonisjs/lucid/types/database`, `@adonisjs/lucid` `migration`, and `@adonisjs/lucid`
`migration:run` are the migration path.

## Durable conversations

`LucidConversationStore` (`adonis-ai-kit/lucid`) is a durable `ConversationStore` (`durable: true`, transactional
`expectedVersion` compare-and-set on `append`, owner-scoping, `ConversationConflictError`, `ConversationNotFoundError`,
cursor pagination). `conversation.owner` is checked on every call.

### Constructing

```ts
import { lucidConversationStore, LucidConversationStore } from 'adonis-ai-kit/lucid'

// app-level factory: `app.container.make('lucid.db')` -> `@adonisjs/lucid/services/db`
const store = await lucidConversationStore(app, { connection: 'pg' })

// from a raw container
import { lucidConversationStoreFromContainer } from 'adonis-ai-kit/lucid'
const store2 = await lucidConversationStoreFromContainer(app.container, { conversationsTable: 'ai_conversations' })

// explicit `Database`
import db from '@adonisjs/lucid/services/db'
const store3 = new LucidConversationStore(db, { connection, conversationsTable, messagesTable })
```

A clear `LucidUnavailableError` is thrown when `@adonisjs/lucid` is missing or no `lucid.db` can be resolved.
`lucidConversationStore(app, opts)`, `lucidConversationStoreFromContainer(container, opts)`.

### Auto-wire

When `@adonisjs/lucid` is present, `AiProvider` auto-wires a durable `LucidConversationStore` if:

- `conversations.durable: true`, or
- `conversations.store: 'lucid'`.

Otherwise `MemoryConversationStore` is kept (`conversations.store` unset, `'memory'`, or an explicit
`ConversationStore` object). `conversations.connection`, `conversations.conversationsTable`,
`conversations.messagesTable` are passed through. `approvals.mode: 'resumable'` **requires a durable store**
(`LucidConversationStore.durable === true`, or `approvals.allowVolatileStore` for tests/dev).

```ts
// config/ai.ts
export default defineConfig({
  // ...
  conversations: { durable: true }, // or { store: 'lucid' }
  approvals: { mode: 'resumable', secret: env.get('AI_APPROVAL_SECRET') }, // needs durable
})
```

`approvals.mode`, `approvals.secret`, `approvalSecret`, `ApprovalSecret`, `approvals.allowVolatileStore`,
`approvals.ttlMs`, `ConversationStore`, `ConversationConflictError`, `conversationStoreContract`, `conversation.owner`
are unchanged.

### Migrations

`stubs/migrations/create_ai_conversations_tables.stub` creates `ai_conversations` + `ai_conversation_messages`
(`BaseSchema`, `@adonisjs/lucid/schema`, `migration`). Publish + run:

```bash
node ace ai:migrate        # scaffolds if missing + invokes @adonisjs/lucid migration:run
node ace migration:run     # @adonisjs/lucid
```

Keep `MemoryConversationStore` if you don't want persistence.

## `container.resolving('lucid.db', ...)`

`@adonisjs/lucid` registers `lucid.db`. `lucidResolving(app, cb)` (`containerResolving(app, 'lucid.db', cb)`) adds an
additive `@adonisjs/lucid` `container.resolving('lucid.db', ...)` hook; it never replaces the binding.
`registerLucidResolvingTestHooks(app)` adds no-op `lucid.db` + `testUtils` hooks.

## Testing

`@adonisjs/lucid` `DatabaseTestUtils` is optional: `lucidDatabaseTestUtils(app, connectionName?)` resolves
`testUtils.db` (registered by `@adonisjs/lucid` via `container.resolving('testUtils', ...)`), else a
`DatabaseTestUtils` export, else `undefined`; never throws. `app.usingVineJS` + `@adonisjs/lucid` `unique`/`exists`
(VineJS database rules registered by `@adonisjs/lucid`) are left intact. `app.usingVineJS` ->
`lucidUsingVineJS(app)`. See [Testing](/guide/testing).
