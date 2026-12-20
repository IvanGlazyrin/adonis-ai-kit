---
description: "Upgrade notes for adonis-ai-kit 1.6.0: TypeScript-level breaking changes, behavior changes, and new optional peer dependencies."
---

# Upgrading to 1.6.0

`1.6.0` deepens the AdonisJS 7 integration. Almost all of it is additive: existing imports and behavior keep working.
This page lists the **breaking changes** first (only two, both TypeScript-level), then the behavior changes worth
knowing about, then the new features and a migration checklist.

> **1.6.1 is a patch release with no breaking changes** (additive `lazyLogger`, HMR meta files for agent
> directories, internal dedupe and quality tooling). See the
> [CHANGELOG](https://github.com/IvanGlazyrin/adonis-ai-kit/blob/main/CHANGELOG.md) for the exact list.

> The package is published as `adonis-ai-kit`. Node 24 or later and `@adonisjs/core ^7.0.0` are required.

## Breaking changes

### 1. `EventSink.emit` accepts `void | Promise<void>`

`EventBuffer` now attaches to a promise-returning sink, so a rejected sink is logged instead of becoming an unhandled
rejection.

```ts
// before: a value-returning sink was assignable to `() => void`
const sink = (event: AiEvent) => counters.set(event.type, 1) // returns Map (non-void)

// after: return nothing
const sink = (event: AiEvent) => {
  counters.set(event.type, 1)
}
```

Sinks that already return `void` or `Promise<void>` are unaffected.

### 2. `AiEvent` / `AiEventType` gained members

The agent-pipeline events (`agent:started`, `agent:finished`, `agent:failed`, `agent:phase`, `agent:tool_call`,
`agent:tool_result`, `approval:pending`, `approval:decided`, `approval:resumed`, `cost`, `fallback_invoked`) were added
to the union. Exhaustive `switch` statements or `never` checks over `AiEvent['type']` must handle them.

```ts
switch (event.type) {
  // ...existing cases
  default: {
    const exhaustive: never = event // add the new cases, or handle them here
    return exhaustive
  }
}
```

## Behavior changes

These do not break the existing API, but they change observable behavior.

- **`AiProvider` lifecycle.** The provider now implements `start()` and `ready()` in addition to
  `register`/`boot`/`shutdown`. `start()` registers `app.terminating(...)` once, so `AiManager.shutdown()` runs on app
  termination; `shutdown()` has a once guard. `warmup` opens no DB/queue/transmit/redis resources and registers no
  routes.
- **`warmup` skips Lucid wiring.** Resolving `'ai'` in `warmup` never resolves `lucid.db` or opens a database.
- **`config/ai.ts` errors propagate.** A throwing `configProvider` resolver (for example a bad
  `defineAiConfigProvider` callback) now raises instead of silently booting an empty
  `{ default: 'openai', providers: {} }` config.
- **`agent:failed` messages are sanitized.** Provider keys and bearer tokens are masked with
  `sanitizeModelTestError` before they reach an observer (AdonisJS emitter, `@adonisjs/transmit`). `errorClass` is
  unchanged.
- **Scoped conversation defaults.** `AgentRunner` merges `ScopedAiManager` / `ai.withDefaults` conversation defaults
  (for example `{ owner }`) before runner and call options: `runner.run({ conversation: { id } })` inherits the scoped
  owner instead of throwing `E_AI_INVALID_ARGUMENT`.
- **Cost events.** `AiManager` passes its observer to the internal `CostTracker`, so recorded costs emit `ai:cost`.
  `AgentRunner` also emits a cost event; if you sum cost events, deduplicate by `callId`/`runId`.
- **Transmit routes.** The explicit `transmit.registerRoutes === true` opt-in runs in `boot()`; `start()` stays
  route-free. `registerAiTransmitRoutes` no longer resolves the unused `'router'` binding.
- **`bin/test.ts` (development only).** Path-like positional Japa arguments are remapped to `--files`, so
  `npm test -- tests/unit/...` works.

### Caveats of the new testing helpers

`bindAi` / `restoreAi` / `resetAi` are **new in 1.6.0** (nothing to migrate). They are async and snapshot-aware:

- `@adonisjs/fold` has no public unbind: `bindValue` adds an entry and `restore`/`restoreAll` only clear swaps. The
  original `'ai'` value is snapshotted and re-bound, but a binding created where none existed cannot be removed
  programmatically.
- `restoreAll()` is only a fallback for containers without `restore`: on `@adonisjs/fold` it clears **every** swap in
  the container, not only the ones the kit created. `restore('ai')` is used first, so unrelated swaps are left alone.
- `withFakeConversationStore` must run **before** the `'ai'` manager is first resolved: the container caches the
  singleton and there is no public API to rebuild it.
- `AiDefaults.conversation` is `Partial<ConversationCallOptions>`: a default conversation may carry only an `owner`.
  Narrow `defaults.conversation?.id` before use; the kit only forwards a conversation that has an `id`.

## New optional peer dependencies

All are optional and lazily imported; install only what you use.

| Package | Used by | Notes |
|---|---|---|
| `@adonisjs/env` `^7.0.0` | `loadEnv`, secrets helpers | Already a transitive dependency of `@adonisjs/core` |
| `@adonisjs/lucid` `^22.0.0` | durable conversations, cost sink, BYOK tables | Already optional before |
| `@adonisjs/queue` `^0.7.0` | `adonis-ai-kit/queue` jobs, scheduler stubs | `Job`, `Locator`, `FakeAdapter` |
| `@adonisjs/transmit` `^3.0.2` | realtime observer/routes | `@adonisjs/transmit/services/main` |
| `@adonisjs/auth` `^10.0.0` | per-request scoped AI, BYOK owner | No runtime import; structural types |
| `@vinejs/vine` | Vine-backed app validation | Metadata only; the kit does not import it |
| `@japa/plugin-adonisjs` | testing helpers | Optional, no-op when missing |

## New features

- **AdonisJS integration helpers** (`adonis-ai-kit/adonis`):
  - app state and paths: `appMode`, `appEnvironment`, `inProduction`, `inDev`, `inTest`, `isWarmup`, `isConsole`,
    `isRepl`, `nodeEnvironment`, `usingVineJS`, `appMetaFiles`, `appRoot`, `appPath`, `appMakePath`, `configPath`,
    `appConfigPath`, `appHostPath`, `hostPath`, `configGet`, `configSet`, `defineAiConfigProvider`;
  - container helpers: `resetAi`, `restoreAi`, `bindAi`, `containerAlias`, `containerBindValue`, `containerResolving`,
    `containerHasBinding`, `containerMake`, `containerIf`, `containerWhen`, `containerConditionalBinding`,
    `containerCreateResolver`, `containerResolverBindValue`, `containerResolverHasBinding`, `terminating`;
  - secrets: `readAppEnv`, `appEnv`, `loadEnv`, `approvalsSecretFromEnv`, `requireApprovalSecret`, `redactSecret`,
    `serializeAs`;
  - HMR meta-file helpers: `AI_CONFIG_META_FILE`, `metaFileNode`, `hasMetaFile`, `ensureMetaFile`,
    `reloadOnMetaFileChange`.
- **Agent-pipeline events**: `ai:agent:*`, `ai:approval:*`, `ai:cost`, `ai:fallback_invoked`; `make:ai-event` and
  `start/events` scaffolding.
- **Testing**: `resetAi`, `restoreAi`, `bindAi`, `bindFakeAi`, `withFakeAi`, `withFakeConversationStore`,
  `resetAiForTest`, `fakeConversationStore`, `fakeModel.reset`, `fakeTools.reset`, optional Lucid/Queue test hooks.
- **Ace**: `ai:sync-catalog`, `ai:migrate`, `make:ai-job`, `make:ai-event`, `make:conversation-store`; `ai:test` now
  uses `AiManager.testModel`.
- **Lucid**: auto-wired durable `LucidConversationStore` (`conversations: { store: 'lucid', durable: true,
  connection, conversationsTable, messagesTable }`), `LucidCostSink` (`llm_cost_records`), `CostSink`/`CostSinkFn`.
- **Queue** (`adonis-ai-kit/queue`): `RunAgentJob`, `ResumeApprovalsJob`, `RegisterAiJobs`,
  `createQueueFakeAdapter`, `withQueueFake`, scheduler and migration stubs. `@adonisjs/queue@0.7` retries **every**
  `execute()` error while `maxRetries` permits; `classifyAgentJobError` / `shouldRetryAgentJob` are advisory only
  (there is no per-error retry hook).
- **Transmit**: `adonisTransmitObserver`, `composeAiObservers`, `registerAiTransmitRoutes`, `AiProviderOptions.transmit`
  and `AiConfig.transmit`.
- **Auth / multi-tenancy**: `ScopedAiMiddleware`, `AuthUserLike`/`AuthLike`/`AuthContextLike`, `ownerFor`, `authUser`,
  `authUserId`, `authOrgId`, `credentialKey`, `UserLlmProvider`/`UserLlmModel`, `DbLlmConfigService`,
  `selectLlmChainForUser`, `userModelResolver`.
- **Error handling**: `aiExceptionToHttp`, `renderAiError`, `HttpExceptionLike`, `httpException`, `isHttpException`,
  `errorStatus`, `errorCode`; `@adonisjs/http-server` exports `errors.E_HTTP_EXCEPTION` (its instances are named
  `HttpException`; there is no named `HttpException` export).
- **New entry points**: `adonis-ai-kit/adonis`, `adonis-ai-kit/queue`.
- **`configure`** now defines `AI_APPROVAL_SECRET` (32 random bytes, omitted from `.env.example`), adds a
  `./config/ai.ts` `metaFiles` entry with `reloadServer: true`, and can scaffold the conversations and
  `llm_cost_records` migrations.
- **Docs**: [AdonisJS Integration](./adonisjs.md), [Adopting in an existing app](./adopting-in-an-existing-app.md),
  [Events & Observability](./observability.md), [Queue & Scheduler](./queue.md), [Realtime Transmit](./transmit.md),
  [Auth & Multi-tenancy](./auth.md), [Error Handling](./errors.md), [Testing](./testing.md).

## Migration checklist

1. Update the package: `npm install adonis-ai-kit@^1.6.0`.
2. Fix `EventSink` implementations that return a value (return `void`).
3. Handle the new `AiEvent` members in exhaustive switches.
4. Re-run `node ace configure adonis-ai-kit` only if you want the new `AI_APPROVAL_SECRET` and `metaFiles` entry (an
   existing config is kept).
5. Install optional peers only for the features you enable (`@adonisjs/queue`, `@adonisjs/transmit`, `@adonisjs/auth`,
   `@adonisjs/lucid`, `@japa/plugin-adonisjs`).
6. Register the kit provider and commands if you have not:
   ```ts
   // adonisrc.ts
   providers: [
     () => import('adonis-ai-kit/providers/ai_provider'),
   ],
   commands: [
     () => import('adonis-ai-kit/commands'),
   ],
   ```
7. Verify:
   ```bash
   npm run typecheck
   npm test
   node ace ai:test
   ```
