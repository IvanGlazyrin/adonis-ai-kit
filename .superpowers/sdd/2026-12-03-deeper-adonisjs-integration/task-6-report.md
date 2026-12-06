# Task 6 — Lucid persistence & cost sink

Additive on `@adonisjs/core` `^7.0.0`; `@adonisjs/lucid` `^22.0.0` optional peer (already in `package.json`, lazy). TDD (failing tests first). One commit. Gates green: `npm run typecheck`, `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`, `npm run test:regression`, `npm run docs:build`. Tests: **1003 passed, 1 skipped** (baseline 965+1; +38). `npm test -- tests/unit/lucid tests/unit/budget tests/unit/conversations` → 126 passed. No `app.env`; no `app.metaFiles`; no `app.errorHandler`; `app.rcFile.metaFiles`; `app.getMode`; no `container.swap('ai')` (`container.bindValue('ai',…)`+`container.restore('ai')`+`restoreAll`); `app.usingVineJS`. Preserved Tasks1-5 + `approvals`, `approvals.mode`, `approvals.mode='resumable'`, `approvals.secret`, `approvals.allowVolatileStore`, `approvalSecret`, `ApprovalSecret`, `conversations`, `conversation.owner`, `ConversationStore`, `MemoryConversationStore`, `LucidConversationStore`, `ConversationConflictError`, `conversationStoreContract`, `CostTracker`, `CostTracker.sink`, `CostSink`, `CostSinkError`, `sink`, `maxRecords`, `enforce`, `AiManager`, `AiProvider`, `ScopedAiManager.withDefaults`, `credentialKey`, `resolver`, `languageModels`, `defaultModels`, `provider/model`, secret masking, `docs`, `approvals` durable, `app.usingVineJS`, `container.resolving`, `DatabaseTestUtils`, `unique`/`exists`. (BYOK Phase 9 untouched.)

## Created

- `src/lucid/lucid_conversation_store_factory.ts` — `lucidConversationStore(app, opts)`, `lucidConversationStoreFromContainer(container, opts)`. `app.container.make('lucid.db')`; fallback `@adonisjs/lucid/services/db`; `new LucidConversationStore(db, opts)`. Optional peer; clear `LucidUnavailableError` (`E_AI_LUCID_UNAVAILABLE`, `@adonisjs/lucid` in message) when `@adonisjs/lucid` missing / no db. `opts` `connection`, `conversationsTable`, `messagesTable`.
- `src/lucid/lucid_cost_sink.ts` — `LucidCostSink` (`CostSink`; `record(record)`; bound `.sink` `CostSinkFn`; `connection`, `table`; inserts `llm_cost_records`; `CostSinkError` on failure; **no sink failure breaks `AiManager`**); `LlmCostRecord`; `LLM_COST_RECORDS_TABLE='llm_cost_records'`; `llmCostRecordOf`. `@adonisjs/lucid` `Database`. Re-exports `CostSink`,`CostSinkFn`,`CostSinkError`.
- `src/lucid/lucid_resolving.ts` — `@adonisjs/lucid` `container.resolving`: `lucidResolving`, `registerLucidResolving`, `LUCID_DB_BINDING='lucid.db'`, `LUCID_PACKAGE='@adonisjs/lucid'`, `LUCID_DB_SERVICE='@adonisjs/lucid/services/db'`, `TEST_UTILS_BINDING='testUtils'`, `LucidResolvingCallback`, `LucidUnavailableError`. `resolveLucidDatabase`. `lucidAvailable`. `@adonisjs/lucid` `DatabaseTestUtils` (`lucidDatabaseTestUtils`, `container.resolving('testUtils',…)`, `registerLucidResolvingTestHooks`; `testUtils.db`; `DatabaseTestUtils`; never throws; `app.usingVineJS`/`lucidUsingVineJS`, `unique`/`exists` intact). `wireLucidConversations`. `@adonisjs/lucid` `migration`, `migration:run`, `@adonisjs/lucid/schema` `BaseSchema`, `@adonisjs/lucid/types/database`.
- `src/lucid/index.ts` — re-exports conversation_store + factory + cost sink + resolving (existing `LucidConversationStore` preserved).
- `stubs/migrations/create_ai_conversations_tables.stub` — conversations migration (`BaseSchema`, `ai_conversations`,`ai_conversation_messages`; preserved).
- `stubs/migrations/create_llm_cost_records_table.stub` — `llm_cost_records` (`BaseSchema`, `migration`, `migration:run`; `increments`, `agent_name`,`provider`,`model`,`*_tokens`,`cost_usd` `double`,`duration_ms`,`conversation_id`,`owner`,`call_id`,`run_id`,`metadata`,`created_at`, indexes).
- Tests `tests/unit/lucid/lucid_conversation_store_factory.spec.ts`, `lucid_cost_sink.spec.ts`, `lucid_resolving.spec.ts`, `resumable_lucid.spec.ts`, `tests/unit/providers/ai_provider_lucid.spec.ts`, `tests/unit/budget/cost_tracker.spec.ts`.
- `docs/guide/lucid.md`, `docs/guide/budget.md`; nav entries.

## Modified

- `src/lucid/conversation_store.ts` — `durable`, `storeKind='lucid'`, `connectionName`, `conversationsTable`, `messagesTable`; `DEFAULT_CONVERSATIONS_TABLE`,`DEFAULT_MESSAGES_TABLE`,`DEFAULT_LUCID_CONVERSATIONS_TABLE`,`DEFAULT_LUCID_MESSAGES_TABLE`; `LucidConversationStoreOptions`. Behavior unchanged.
- `src/lucid/index.ts`.
- `providers/ai_provider.ts` — `wireLucidConversations`: auto-wire durable `LucidConversationStore` when `@adonisjs/lucid` present + `conversations.durable` / `conversations.store==='lucid'`; keep `MemoryConversationStore`; `approvals.mode='resumable'` requires durable (`approvals.allowVolatileStore`); warmup no resource wiring. No `container.swap('ai')`.
- `configure.ts` — `llmCostRecordsMigrationStub`; optional `@adonisjs/lucid` `llm_cost_records` note; `conversationsMigrationStub` preserved. `stubs/main.ts` `llmCostRecordsMigrationStub`.
- `src/budget/cost_tracker.ts` — `CostSink`; `sink` not awaited; `CostSinkError`; `maxRecords`. (`CostSinkError extends Error`, `code='E_AI_COST_SINK_ERROR'`, kept `src/budget` portable — no `AiException` import.)
- `src/budget/types.ts` — `CostSink`, `CostSinkFn`.
- `src/types.ts` — `BudgetConfig.sink?: CostSink`; `enforce`; `AiConfig.conversations` (`ConversationsConfig`) `store?: ConversationStore|'memory'|'lucid'`, `durable`, `connection`, `conversationsTable`, `messagesTable`.
- `src/ai_manager.ts` — `conversationStoreOf`. `src/conversations/conversations.ts` — `conversationStoreOf`.
- `CHANGELOG.md` `[Unreleased]`.

## `approvals.mode='resumable'` + `LucidConversationStore`

`approvals.mode='resumable'` (+ `approvals.secret`≥32 bytes; `approvals.allowVolatileStore` off) requires a **durable** store; auto-wired `LucidConversationStore.durable===true`. Tests verify pause→`resolveApprovals` across a reopened DB, and rejection with non-durable `MemoryConversationStore`. `conversations.durable` auto-wires Lucid. `approvals`/`approvalSecret`/`ApprovalSecret` unchanged.

## `@adonisjs/lucid` verification & what not checked

`@adonisjs/lucid` `22.4.2` (installed `node_modules/@adonisjs/lucid`); `@adonisjs/lucid` `^22.0.0` optional peer. Context7 was attempted (`resolve-library-id` `/adonisjs/lucid`, `query-docs`); the user stated Context7 `@adonisjs/lucid` unavailable/ECONNRESET, so facts were **verified against installed sources**:

- `@adonisjs/lucid` root exports only `errors`,`configure`,`stubsRoot`,`defineConfig`; **`Database` is `@adonisjs/lucid/database`**, not root. `@adonisjs/lucid/schema`→`BaseSchema`; `@adonisjs/lucid/types/database`; `@adonisjs/lucid/migration`→`MigrationRunner`,`SchemaDumper`; `@adonisjs/lucid/migration` + `@adonisjs/lucid` `migration:run`; `@adonisjs/lucid/services/db` default `db` (`@adonisjs/core/services/app`, `app.booted`, `app.container.make(Database)`).
- `@adonisjs/lucid/database` `Database` `connection`,`table`,`from`,`transaction`,`multiInsert`,...; `QueryClientContract`,`TransactionClientContract`.
- `@adonisjs/lucid` `container.resolving('lucid.db'…)`; `DatabaseServiceProvider` binds `Database`, aliases `lucid.db`, `container.resolving('testUtils',…)` + `TestUtils.macro('db',…)`; `app.usingVineJS`; `unique`/`exists` (`defineValidationRules`).
- **`@adonisjs/lucid` `DatabaseTestUtils` is NOT re-exported from package root** (`@adonisjs/lucid` `22.4.2` exports map); it lives at `build/src/test_utils/database.js`. We **do not import a non-exported subpath**; `lucidDatabaseTestUtils` uses `testUtils.db`, an optional `DatabaseTestUtils` export, else `undefined`. Context7 `@adonisjs/lucid/test_utils` (`import testUtils from '@adonisjs/lucid/test_utils'`) is **not** available in installed `22.4.2`.
- knex `table.double`, `table.float`, `table.decimal`, `table.increments`, `table.string`, `table.integer`, `table.text`, `table.timestamp`, `table.index`, `table.unique`, `table.references`, `table.inTable`, `table.onDelete`.

**Not checked:** real PostgreSQL runtime (`LUCID_TEST_CLIENT=pg` not run; SQLite better-sqlite3 used); `@adonisjs/lucid` `migration:run` against a live app (no own runner; scaffold+invoke preserved from Task 5); a consumer app without `@adonisjs/lucid` installed (package is a devDependency here; `LucidUnavailableError` path tested structurally, and `import('@adonisjs/lucid…')` failure branches are defensive); `@adonisjs/lucid` `DatabaseTestUtils` `migrate/truncate/wrapInGlobalTransaction` execution against a real Ace `testUtils` binding (resolution tested); `@adonisjs/lucid` `unique`/`exists` runtime VineJS registration on a real app (left intact; `app.usingVineJS` checked); `@adonisjs/lucid` `migration` `MigrationRunner` API beyond stub + `migration:run`. Context7 for `@adonisjs/lucid` was attempted and reported unavailable by the task; installed sources used. Phase 9 BYOK (`user_llm_providers`, `@adonisjs/auth`, `credentialKey`, `resolver`, `languageModels`, `ScopedAiManager.withDefaults`, `conversation.owner` …) untouched.

## TDD

Failing tests first (`lucidConversationStore is not a function`, `CostSink`, `CostSinkError`, `LucidCostSink`, `lucidResolving`, `wireLucidConversations`, provider auto-wire, `approvals.mode='resumable'` durable, `maxRecords`, `enforce`, `llm_cost_records`, `llmCostRecordOf`) → green.

---

## Fix round 1/5

- **`CostSinkError` placement**: moved `CostSinkError` below all imports in `src/budget/cost_tracker.ts` (import/first; no statements between imports).
- **`configure.ts` `llm_cost_records` scaffolding**: `configure` now `codemods.makeUsingStub(stubsRoot, llmCostRecordsMigrationStub, {})`, scaffolds `create_llm_cost_records_table` (not merely a note), then invokes/advises `@adonisjs/lucid` `migration:run` (`kernel.hasCommand`+`kernel.exec`, fallback `node ace migration:run`; optional; never own runner; `@adonisjs/lucid` `commands` app-owned). Conversations migration preserved. `LUCID_MIGRATION_RUN_COMMAND='migration:run'`. **No backticks in rendered stub body** (`create_llm_cost_records_table.stub`; tempura). `@adonisjs/lucid` optional.
- **`LucidCostSink implements CostSink`.** `CostSink` redefined as `interface CostSink { record(record: AgentCostRecord): void|Promise<void> }`; `CostSinkFn` `(record)=>void|Promise<void>`; `CostSinkLike=CostSinkFn|CostSink`. `CostTracker.sink?: CostSinkFn|CostSink`; `BudgetConfig.sink?: CostSink|CostSinkFn`; `CostTracker` `costSinkOf` normalizes fn|object; not awaited; swallowed; `CostSinkError`. `CostSink` preserved + `LucidCostSink`. (plain `CostSinkFn` still accepted.)
- **`ConversationsConfig`.** `src/types.ts` `AiConfig.conversations`. Reuse `ConversationsConfig` for `conversationStoreOf` and `wireLucidConversations`; `LucidConversationsShape=ConversationsConfig`. `@adonisjs/lucid` `app.usingVineJS`, `container.resolving`, `DatabaseTestUtils`, `unique`/`exists`, `@adonisjs/lucid/database`, `@adonisjs/lucid/schema`, `migration`, `migration:run`, no `app.env`/`app.metaFiles`/`app.errorHandler`, `app.rcFile.metaFiles`, `app.getMode`, no `container.swap('ai')`, `@adonisjs/core ^7.0.0`, `@adonisjs/lucid ^22.0.0` optional lazy; `approvals`, `approvals.mode='resumable'`, `CostTracker`, `CostSink`, `CostSinkError`, `LucidConversationStore`, `ConversationStore`, `MemoryConversationStore`, `conversationStoreContract`, `conversation.owner`, secret masking preserved.

## Fix round 1/5 verification

TDD + gates green: `npm run typecheck`, `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`, `npm run test:regression`, `npm run docs:build`. **1003 passed, 1 skipped.** `tests/unit/lucid tests/unit/budget tests/unit/conversations` → 128. `tests/unit/configure.spec.ts` updated: `files.length===2` (conversations + `llm_cost_records`); `migration:run`.

## Fix round 2/5

- `CostSinkError` moved below **all** imports in `src/budget/cost_tracker.ts`, including `./pricing.js`; no statements between `import`s; `import/first`. No other changes. Re-ran `npm run typecheck`, `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`, `npm run test:regression`, `npm run docs:build`. **1003 passed, 1 skipped.** Preserved rest.
