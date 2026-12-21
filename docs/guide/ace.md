---
description: "Full Ace CLI reference for AdonisJS 7: every kit command (ai:test, ai:sync-catalog, ai:migrate, generators) with flags and behavior."
---

# Ace CLI Commands (AdonisJS 7)

`adonis-ai-kit` registers first-party commands with the AdonisJS **Ace CLI**. `node ace add adonis-ai-kit` / `node ace configure adonis-ai-kit` adds `adonis-ai-kit/providers/ai_provider` and `adonis-ai-kit/commands` to `adonisrc.ts` (`commands: [() => import('adonis-ai-kit/commands')]`).

The command loader (`adonis-ai-kit/commands`) exports `getMetaData()` / `getCommand(metaData)`. `getMetaData()` is cached; results are additive. All commands extend `BaseCommand` from `@adonisjs/core/ace`; they use `flags` / `args` where they take input, and the `make:*` commands scaffold files with `createCodemods().makeUsingStub(...)`. `@adonisjs/lucid` and `@adonisjs/queue` are **optional peers** loaded lazily; kit commands never shadow `@adonisjs/lucid` `migration:run`, `@adonisjs/lucid` `make:migration`, `@adonisjs/lucid/commands`, `@adonisjs/queue` `make:job`, or `@adonisjs/queue/commands`. Apps register those separately.

---

## `ai:test` {#ai-test}

`startApp: true`. Probe every configured provider (or one) using **`AiManager.testModel`** — no circuit-breaker or cost-tracker side effects; errors are classified and **secrets are masked** (`sanitizeModelTestError`, provider `apiKey` / `providerSecret`, `resolved.apiKey`, `extraSecrets`; `ApprovalSecret` redaction preserved).

```bash
node ace ai:test
node ace ai:test --provider=anthropic --model=claude-sonnet-5-5 --prompt="Say PONG"
```

| Flag | Description |
| :--- | :--- |
| `--provider` | Test only this provider |
| `--model` | Model to test with (default: provider `defaultModel`) |
| `--prompt` | Test prompt (default asks for "PONG" and the model identity) |

### Output

The table has the columns `Provider`, `Model`, `Status`, `Latency`, `Circuit Breaker` and `Cost ($)`. `Status` is `✔ OK` or `✖ FAILED`. Each model's answer is logged, followed by the total session cost and tokens.

---

## `ai:sync-catalog` {#ai-sync-catalog}

`commandName='ai:sync-catalog'`, `startApp: true`. Refresh the models.dev catalog used by `CatalogModelResolver` / `ModelsDevSource` (no model calls; no secrets logged):

```bash
node ace ai:sync-catalog
```

Resolves `ai` via `app.container.make('ai')`, calls `CatalogModelResolver.invalidateCache()`, `ModelsDevSource.resetCache()`, then `ModelsDevSource.refresh({ forceRemote: true })`. `CatalogModelResolver.invalidateCache` and `ModelsDevSource` are preserved.

**No network in tests:** inject a `ModelsDevCatalog` (or compatible `CatalogSource`) via `command.modelsDevCatalog`, `command.catalog`, `command.source`, or `run(injected)`. When injected, nothing is fetched or read from disk.

---

## `ai:migrate` {#ai-migrate}

`commandName='ai:migrate'`, `startApp: true`. Lazy **`@adonisjs/lucid`** (optional peer). When `@adonisjs/lucid` is not installed, exits `1` with a clear message.

```bash
node ace ai:migrate
```

1. Scaffolds `stubs/migrations/create_ai_conversations_tables.stub` → `database/migrations/<timestamp>_create_ai_conversations_tables.ts` (`app.migrationsPath(...)`) **only if no `*create_ai_conversations_tables*` migration exists**. Creates `ai_conversations` + `ai_conversation_messages`.
2. **Invokes / advises AdonisJS Lucid `migration:run`.** Register `@adonisjs/lucid/commands`. If `migration:run` is registered it is executed; otherwise you are told to run `node ace migration:run`.

**No own migration runner.** `@adonisjs/lucid` `migration:run` owns migration execution. `conversationStoreContract`, `LucidConversationStore`, `ConversationConflictError`, `ConversationNotFoundError`, `ConversationCorruptError`, `conversations`, `approvals.mode='resumable'` (durable store) are unaffected.

---

## `make:ai-agent` {#make-ai-agent}

`commandName='make:ai-agent'`, `startApp: false`. Scaffold a typed agent class in `app/ai/agents/` via `createCodemods().makeUsingStub(stubsRoot, 'make/agent.stub', ...)`; `--provider` / `--model` / `--max-tokens` (default 2048); input validated; never overwrites. See [Agents](./agent-manifests.md).

```bash
node ace make:ai-agent CodeReviewer --provider=anthropic --model=claude-sonnet-5-5 --max-tokens=4096
```

This creates `app/ai/agents/code_reviewer_agent.ts` with a `CodeReviewerAgent` class (agent name `codereviewer-agent`), a system prompt, and `run()` / `stream()` methods that call `ai.generateText()` / `ai.streamText()` with the provider, model and `maxOutputTokens`. The file default-exports an instance and is generated from a stub, so an app can override it with `stubs/make/agent.stub`.

The input is checked before anything is written, because it ends up in generated code. The command fails with exit code 1 when:

- the name is not letters and digits starting with a letter (`/^[A-Za-z][A-Za-z0-9]*$/`), so `../x` or `a/b` is rejected;
- `--provider` or `--model` contains anything other than letters, digits and `_ . / : @ -`;
- `--max-tokens` is not a positive integer.

Agents loaded with `ai.agent()` are Markdown manifests, not classes. To create one, write the manifest by hand (see [Agents & Manifests](./agent-manifests.md)).

---

## `make:ai-job` {#make-ai-job}

`commandName='make:ai-job'`, `startApp: false`, `staysAlive: false`. Scaffold `app/ai/jobs/<snake_case>_job.ts` from `stubs/make/ai_job.stub` via `makeUsingStub`. Generated class extends **`@adonisjs/queue` `Job`** (`execute()`, `failed(error)`, `static options`, `payload`, `Job.dispatch(...)`).

**Optional peer `@adonisjs/queue`.** `make:ai-job` does **not** shadow `@adonisjs/queue` `make:job`. Register `@adonisjs/queue/commands`, `@adonisjs/queue` `Locator.register` / `Locator.registerFromGlob`, `@adonisjs/queue` `jobFactory`, `queue.manager`, `@adonisjs/queue/services/main`. Use `@adonisjs/queue` `make:job` for a plain (non-AI) job. No-op/safe when `@adonisjs/queue` is absent until you run the generated code.

---

## `make:ai-event` {#make-ai-event}

`commandName='make:ai-event'`, `startApp: false`. `stubs/make/ai_event.stub` + `stubs/start/events.stub`. Creates `start/events.ts` if missing (never overwrites) and appends `emitter.on('ai:<name>', ...)`. `ai:` prefix added if missing. See [Events & Observability](./observability.md).

---

## `make:conversation-store` {#make-conversation-store}

`commandName='make:conversation-store'`, `startApp: false`. Scaffold `app/ai/conversation_stores/<snake_case>_conversation_store.ts` from `stubs/make/conversation_store.stub` via `makeUsingStub`.

Generated class implements `ConversationStore` (`adonis-ai-kit/conversations`): `durable`, `create`, `load`, `append`, `list`, `delete`; `ConversationChange`, `ConversationPage`, `ConversationListResult`, `ConversationRecord`, `JsonValue`; owner-scoping; compare-and-set `expectedVersion` (`ConversationConflictError`, `ConversationNotFoundError`, `ConversationCorruptError`). `durable=true` is required for `approvals.mode='resumable'`. Verify with **`conversationStoreContract(() => new X())`** (`adonis-ai-kit/testing`). See [Conversations](./conversations.md).

---

## `configure` {#configure}

`node ace configure adonis-ai-kit` (`@adonisjs/core` `Configure`, `createCodemods`, `@poppinss/prompts`):

- `addProvider('adonis-ai-kit/providers/ai_provider')`, `addCommand('adonis-ai-kit/commands')`.
- `@adonisjs/env` env vars + `Env.schema.string.optional()`: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `AI_APPROVAL_SECRET`; `AI_APPROVAL_SECRET` = 32 random bytes base64, `omitFromExample` (not in `.env.example`); nothing secret hardcoded/logged. **No `app.env`.**
- `stubs/config/ai.stub` → `config/ai.ts` (existing file kept); `app.configPath('ai.ts')`; `approvals.secret` >= 32 bytes; `approvals.mode='blocking'`; `conversations`. `stubsRoot` (`stubs/main.ts`).
- `@poppinss/prompts` `confirm` → optionally publish `stubs/migrations/create_ai_conversations_tables.stub`. `@adonisjs/lucid` optional. `@adonisjs/lucid/commands` remains app-owned; `@adonisjs/queue/commands` is added when the package is installed.

---

## Stubs {#stubs}

`stubsRoot` + `codemods.makeUsingStub`. Kit stubs: `config/ai.stub`, `make/agent.stub`, `make/ai_event.stub`, `make/ai_job.stub`, `make/conversation_store.stub`, `make/fake_ai.stub`, `make/scoped_ai_middleware.stub`, `make/transmit_routes.stub`, `start/events.stub`, `start/scheduler.stub`, `start/transmit.stub`, `app/exceptions/ai_handler.stub`, `migrations/create_ai_conversations_tables.stub`, `migrations/create_llm_cost_records_table.stub`, `migrations/create_user_llm_tables.stub`, `migrations/queue_jobs_schedules.stub` (see `stubs/main.ts`). Apps can override in `stubs/`.
