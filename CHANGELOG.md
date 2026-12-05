# Changelog

All notable changes to `adonis-ai-kit` are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Ace commands & configure hardening (`@adonisjs/core` `^7.0.0`, additive; `@adonisjs/lucid`/`@adonisjs/queue` optional & lazy). New commands `ai:sync-catalog`, `ai:migrate`, `make:ai-job`, `make:conversation-store` (existing `ai:test`, `make:ai-agent`, `make:ai-event` unchanged/preserved). All extend `BaseCommand`; `flags`/`args`; `startApp`; `staysAlive`; `app.container.make(...)`; `@adonisjs/queue make:job` / `@adonisjs/lucid migration:run` not shadowed.
  - `ai:sync-catalog` (`startApp:true`): `app.container.make('ai')`, `CatalogModelResolver.invalidateCache()`, `ModelsDevSource.resetCache()` + `ModelsDevSource.refresh({forceRemote:true})`; no model calls; no secrets; **no network in tests** via `ModelsDevCatalog` injection (`command.modelsDevCatalog`/`command.catalog`/`command.source`/`run(injected)`).
  - `CatalogModelResolver.invalidateCache()` added; `CatalogModelResolver`, `ModelsDevSource`, `ModelsDevCatalog`, `ModelsDevSource.refresh`, `resetCache`, `ModelsDevSource`, `CatalogModelResolver.invalidateCache`, `conversationStoreContract`, `ConversationStore` preserved.
  - `ai:migrate` (`startApp:true`): lazy `@adonisjs/lucid`; clear error + `exitCode=1` when missing; scaffolds `stubs/migrations/create_ai_conversations_tables.stub` (`ai_conversations` + `ai_conversation_messages`; `app.migrationsPath`) only if no `*create_ai_conversations_tables*`; **invokes/advises AdonisJS `@adonisjs/lucid` `migration:run`** (register `@adonisjs/lucid/commands`); **no own migration runner**.
  - `make:ai-job` (`startApp:false`): `stubs/make/ai_job.stub`, `createCodemods().makeUsingStub`, `app/ai/jobs/*_job.ts`, optional `@adonisjs/queue` `Job`, `JobOptions`, `execute`, `failed`, `dispatch`, `Locator`, `@adonisjs/queue/commands`, `make:job` coexistence; never overwrites.
  - `make:conversation-store` (`startApp:false`): `stubs/make/conversation_store.stub`, `ConversationStore`, `durable`, `create/load/append/list/delete`, `ConversationChange`, `ConversationPage`, `ConversationListResult`, `ConversationConflictError`, `ConversationNotFoundError`, owner-scoping, `expectedVersion`, `conversationStoreContract`, `approvals.mode='resumable'`, `app/ai/conversation_stores/*`; never overwrites.
  - `make:ai-event` (`make/ai_event.stub`, `start/events.stub`, `makeUsingStub`, `emitter`, `EventsList`, `ai:*`) preserved; registered.
  - `make:ai-agent` preserved; uses `agentStub`.
- `ai:test` uses **`AiManager.testModel`** (`testLanguageModel`; `startApp:true`). Secret masking preserved: `sanitizeModelTestError`, `extraSecrets`, `providerSecret`, `resolved.apiKey`, provider `apiKey`; `safeMessage`; no circuit-breaker/cost-tracker side effects; `@poppinss/prompts`; secret-masking tests remain. Additive (`ai:test` flags unchanged).
- `commands/main.ts`: `getMetaData()` cache + `getCommand(metaData)` preserved; additive loaders for `ai_sync_catalog`, `ai_migrate`, `make_ai_job`, `make_conversation_store`, `make_ai_event`; `CommandMetaData`; `commands` export `adonis-ai-kit/commands`.
- `configure` hardening (`@adonisjs/core/commands/configure`, `createCodemods`, `@poppinss/prompts`, `stubsRoot`): `@poppinss/prompts` `confirm`; `@adonisjs/lucid` optional; publish `migrations/create_ai_conversations_tables.stub` only when confirmed; points to `node ace ai:migrate` / `node ace migration:run`; app-owned `@adonisjs/lucid/commands`, `@adonisjs/queue/commands`, `@adonisjs/queue make:job`, `@adonisjs/lucid migration:run` not auto-added. `stubs/config/ai.stub` additive comments (`make:conversation-store`, `ai:test`, `ai:sync-catalog`, `ai:migrate`, `migration:run`); `app.configPath('ai.ts')`; `@adonisjs/env`; no `app.env`; `AI_APPROVAL_SECRET`. `@adonisjs/core ^7.0.0`.
- `stubs/main.ts` additive exports `aiEventStub`, `startEventsStub`, `agentStub`, `aiJobStub`, `conversationStoreStub`; `aiConfigStub`, `conversationsMigrationStub`, `fakeAiStub`, `stubsRoot`. New stubs `stubs/make/ai_job.stub`, `stubs/make/conversation_store.stub`, `stubs/make/ai_event.stub`, `stubs/migrations/*`; no `app.metaFiles`/`app.errorHandler`; `app.rcFile.metaFiles`.
- `docs/guide/ace.md`.
- AdonisJS testing integration (`adonis-ai-kit/testing`, additive; `@adonisjs/core` `^7.0.0`): `src/testing/adonis.ts`, `src/testing/reset.ts`, `src/testing/with_fake_ai.ts`, `stubs/make/fake_ai.stub` (`fakeAiStub`). `resetAi(app)`, `restoreAi(app)`, `bindAi(app, ai)`, `bindFakeAi(app, fake)`, `withFakeAi(app, fake, fn)` (`try/finally`), `withFakeConversationStore(app, store, fn)`, `resetAiForTest(app, options?)`. The `'ai'` key uses `container.bindValue('ai', ...)` + `container.restore('ai')` (`container.restoreAll()` fallback); **`container.swap` is never called** on `'ai'` (class-only). Test-mode detection `app.inTest`, `app.getMode() === 'test'`, `app.getEnvironment() === 'test'`, `app.usingVineJS` (`isAiTestApp`, `usingVineJS`); `AiProvider.start()` registers additive testing hooks in test mode. No `app.env`, no `app.metaFiles`, no `app.errorHandler`; `app.rcFile.metaFiles`. Optional & lazy (no-op when package missing): `@adonisjs/core/test_utils` (`TestUtils`, `adonisTestUtils`), `@japa/plugin-adonisjs` (`pluginAdonisJS`, `japaAdonisJsPlugin`), `@adonisjs/lucid` `DatabaseTestUtils` (`lucidDatabaseTestUtils`, `container.resolving('testUtils', ...)`, `unique`/`exists`, `app.usingVineJS`), `@adonisjs/queue` `FakeAdapter` (`queueFakeAdapter`). Preserved `fakeModel`, `fakeProvider`, `fakeTools`, `fakeLanguageModels`, `fakeResolver`, `fakeApiError`, `conversationStoreContract`, `fakeConversationStore`, `AiManager`, `ScopedAiManager`, `AgentRunner`, `approvals`, secret masking. `fakeModel.reset`, `fakeTools.reset`. New `docs/guide/testing.md` section.
- AdonisJS agent-pipeline events. `AiEvent` extended (existing `call:*`, `attempt:started`, `step:finished`, `fallback`, `breaker:state` unchanged) with agent events `agent:started`, `agent:finished`, `agent:failed`, `agent:phase`, `agent:tool_call`, `agent:tool_result`, `approval:pending`, `approval:decided`, `approval:resumed`, `cost`, plus `fallback_invoked`. AdonisJS `EventsList` gains `ai:agent:*`, `ai:approval:*`, `ai:cost`, `ai:fallback_invoked` (alias of `ai:fallback`, emitted alongside it). Types `AiEventType`, `AiAgentEvent`, `AiAgentEventType`, `AiEventListener`, `AiAgentEventBase`; `emitAiEvent(observer, event)` (no-op without observer; observer errors swallowed). `AgentRunner` adds optional `observer?: AiObserver`, emits agent events in `run`, `resume`, `scoped` paths; `agent.scoped(overrides)` returns a scoped runner sharing observer; `agent.resume(options, decisions)` emits `approval:decided`/`approval:resumed` then runs; `ScopedAiManager.withDefaults` precedence unchanged; `AiDefaults.observer`. `CostTracker` adds optional `observer`, reports `ai:cost`. `emitterObserver` swallows emitter/listener errors; `transmitObserver` swallows `broadcast` errors; `EventBuffer` sink errors logged not thrown. `NamedEventEmitter` preserved. `start/events` scaffolding: `node ace make:ai-event <name>` (`make:ai-event`, `stubs/start/events.stub`, `stubs/make/ai_event.stub`, `codemods.makeUsingStub(stubsRoot, 'start/events.stub', {})`, appends `emitter.on('ai:…', …)`, registered in `commands/main.ts`). New `docs/guide/events.md`. `@adonisjs/core ^7.0.0`. Additive.

- AdonisJS app state, config & secrets (`adonis-ai-kit/adonis`, also re-exported from `adonis-ai-kit`): `src/adonis/app_state.ts`, `src/adonis/config.ts`, `src/adonis/secrets.ts`. App-state wrappers `appMode`, `appEnvironment`, `inProduction`, `inDev`, `inTest`, `isWarmup`, `isConsole`, `isRepl`, `nodeEnvironment`, `usingVineJS`, `appMetaFiles` (`app.rcFile.metaFiles`, never `app.metaFiles`); **no `app.env`, no `app.metaFiles`, no `app.errorHandler`**. Paths (`src/host_paths.ts`): `appRoot`, `appPath`, `appMakePath`, `configPath`, `appConfigPath`, `appHostPath`, `hostPath`; `app.appRoot`/`app.makePath`/`app.configPath`/`app.hostPath`. Config: `configGet`, `configSet`, `appConfigPath`, `defineAiConfigProvider` (`@adonisjs/core` `configProvider`); `AiProvider.register()` reads `app.config.get('ai')` + resolves a `configProvider`. Env & secrets via `@adonisjs/env` / `@adonisjs/core/env` (`@adonisjs/env` `Env`, `env.get`; **no `app.env`, no `@adonisjs/core/services/env`**): `readAppEnv`, `appEnv`, `loadEnv`, `approvalsSecretFromEnv(env, 'AI_APPROVAL_SECRET', 'APP_KEY')`, `requireApprovalSecret`, `approvalSecret`, `ApprovalSecret`, `redactSecret`, `serializeAs`, `APPROVAL_SECRET_MIN_BYTES`, `SerializeAs`. `approvals.secret` (`AiConfig`) >= 32 bytes, `approvals.mode` default `blocking`; `ApprovalSecret` redacts JSON/String/`util.inspect`; secrets never logged; secret masking not regressed. `@adonisjs/env` peer. `src/types.ts` `SerializeAs`; `src/define_config.ts` re-exports `ApprovalSecret`. `@adonisjs/core ^7.0.0`. Additive.
- `configure` (`node ace configure adonis-ai-kit` / `node ace add adonis-ai-kit`) also defines `AI_APPROVAL_SECRET` and `ANTHROPIC_API_KEY`: `defineEnvVariables({ OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', AI_APPROVAL_SECRET: randomBytes(32).toString('base64') }, { omitFromExample: ['AI_APPROVAL_SECRET'] })`; `defineEnvValidations` `Env.schema.string.optional()` for `OPENAI_API_KEY`/`ANTHROPIC_API_KEY`/`AI_APPROVAL_SECRET`; generated `AI_APPROVAL_SECRET` not written to `.env.example`. `stubs/config/ai.stub` uses `@adonisjs/env`, scaffolds `approvals: { secret: env.get('AI_APPROVAL_SECRET'), mode: 'blocking' }` + `conversations`, no hardcoded secret; still registers `adonis-ai-kit/providers/ai_provider` + `adonis-ai-kit/commands`. `stubs/main.ts` `aiConfigStub`. New `docs/guide/approvals.md`.
- AdonisJS provider lifecycle & IoC helpers (`adonis-ai-kit/adonis`, also re-exported from `adonis-ai-kit`): `AiProvider` now implements `ContainerProviderContract.start()` / `ready()` in addition to `register` / `boot` / `shutdown`. `start()` registers `app.terminating(...)` once (not in `register`, no routes) so `AiManager.shutdown()` runs on app termination, skips optional resource wiring in `warmup` mode, and `ready()` is a no-op never called in `warmup`. `shutdown()` tolerates an unbuilt manager. Container helpers `resetAi`, `restoreAi`, `bindAi`, `aiContainer`, `containerAlias`, `containerBindValue`, `containerResolving`, `containerHasBinding`, `containerMake`, `terminating`; application-mode helpers `appMode`, `isWarmup`, `isTest`, `isConsole`, `isProduction`. The string `'ai'` key uses `container.bindValue('ai', ...)` + `container.restore('ai')`, never `container.swap` (class-only); `app.getMode()` returns `run|console|repl|test|warmup`; warmup opens no DB/queue/transmit/redis and registers no routes; `app.rcFile.metaFiles` (not `app.metaFiles`); no `app.env` / `app.errorHandler`. `app.terminating`, `app.ready`, `app.booted`, `app.starting`, `app.terminated`, `app.container.make(...)` (`lucid.db`, `emitter`, `logger`, `transmit`, `auth.manager`, `queue.manager`, `redis`, `app`, `router`, `migrator`, where present), `@adonisjs/core/services/app`, `@adonisjs/core/services/*`, `@adonisjs/*/services/main`, `@adonisjs/lucid/services/db`. New `docs/guide/adonisjs.md`.
- `ai.withDefaults(defaults)` (`ScopedAiManager`): creates a lightweight scoped view over `AiManager` sharing the same circuit breaker, cost tracker, tool registry, catalog, and drivers, with bound defaults (`models`, `provider`, `model`, `budget`, `conversation`, `onEvent`, `onFallback`, `metadata`, `toolGuard`, `approvals`, `jsonRecovery`, `promptCache`, `maxSteps`, `stopWhen`, `abortSignal`). `scoped.agent()` and `scoped.chat()` inherit those defaults.
- `ai.testModel(target, options)` and `testLanguageModel()` / `sanitizeModelTestError()` (`adonis-ai-kit/models`): probes a configured provider, model reference, or user-supplied credential without touching `CircuitBreaker` or `CostTracker`, returning `{ ok, provider, model, latencyMs, response?, errorClass?, safeMessage? }` with secrets redacted.
- `AiConfig` transport & ergonomics: `fetch` (passed to `ModelsDevSource`, `LanguageModelFactory`, and built-in SDK drivers), `BaseProviderConfig.fetch`, `timeoutMs`, `acp` defaults, `defaultModels`, `jsonRecovery`, and `resolver: 'catalog'` (wires the built-in `ModelsDevSource` and configured provider keys/URLs automatically).
- `ModelsDevSource.buildResolvedModel(input)` (`adonis-ai-kit/catalog`): builds a `ResolvedModel` from a catalog/DB record, enriching `npm`, `apiUrl`, and `headers` from the catalog.
- `transmitObserver(transmit, channelFor)` (`adonis-ai-kit/events`): forwards `AiEvent`s to `@adonisjs/transmit` channels.
- `response.streamAI(stream, { mode: 'events' })`: streams `fullStream` parts (`text-delta`, `tool-call`, `tool-result`, `tool-error`, `finish-step`, `finish`) as SSE frames.
- `AgentRunnerOptions` & `ChatBuilder` (`ai.chat()`): expanded with `models`, `budget`, `conversation`, `approvals`, `jsonRecovery`, `promptCache`, `maxSteps`, `stopWhen`, `onEvent`, `onFallback`, `abortSignal`, `metadata`, `providerOptions`, and `AgentRunnerOptions.useManifestSchema`.

### Changed

- `AiConfig.resolver` now accepts `'catalog'` in addition to a `ModelResolver` object, wiring the built-in `ModelsDevSource` and `config.providers` keys/URLs automatically; omitting `resolver` keeps the fail-closed `ProviderConfigError` for string entries in `models` chains.
- `generateText<T>`, `streamText<T>`, `AgentRunner.run<T>`, `AgentRunner.runStream<T>`, and `ChatBuilder` now infer `output: T` when `schema: z.ZodType<T>` is passed; `stream.consume()` now also populates `output`, `toolCalls`, `toolResults`, `steps`, `costUsd`, and `conversation`.

### Fixed

- `bindAi` / `restoreAi` / `resetAi` restoration on real `@adonisjs/fold`: `bindAi` (now async) snapshots the original `'ai'` (hadBinding + resolved value) before `container.bindValue('ai', ...)`; `restoreAi` / `resetAi` (now async) still call `container.restore('ai')` + `container.restoreAll()` and restore the original value via `container.bindValue('ai', original)`. `container.swap` stays class-only; `'ai'` is never swapped. Residual no-public-unbind on `@adonisjs/fold` documented.
- `AiProvider.shutdown()` provider-level once guard: AdonisJS runs `app.terminating` hooks then provider `shutdown`, so `AiManager.shutdown()` (and `config.languageModels.shutdown()`) no longer runs twice.
- `AiProvider.start()` only marks `app.terminating` registered inside `typeof app.terminating === 'function'`, and uses `isWarmup(app)` once (no redundant `app.getMode?.() === 'warmup'`; `appMode` is fault-tolerant).

## [1.5.0] - 2026-11-25

### Added

- `adonis-ai-kit/core`: every export except the `response.streamAI()` macro and the `configure` hook, for workers, scripts and libraries that build on the kit. Outside an AdonisJS process, default folders resolve under the working directory, as before.
- `new AiManager(config, options)`: the services the manager uses instead of creating its own (`logger`, `costTracker`, `toolRegistry`, `catalog`, `agentLoader`, `confirmation`, `mcp`) as one object, plus `circuitBreaker`, so code that runs `runModelChain` itself can share the manager's breaker. `AiManagerOptions` is exported.
- Call events: every `generateText`, `streamText` and `generateObject` call reports `call:started`, `attempt:started`, `step:finished`, `fallback` and then exactly one `call:completed` or `call:failed`; a breaker the manager builds reports `breaker:state`. Receive them per call with `onEvent`, or for every call with `new AiManager(config, { observer })`. The service provider forwards them to the AdonisJS emitter as `ai:<type>`, typed in `EventsList`. A handler that throws or rejects is logged and never fails the call. See `docs/guide/observability.md`.
- `adonis-ai-kit/events`: the `AiEvent` types, `emitterObserver(emitter)` and `EventBuffer`, a bounded queue that holds events until a sink is attached (moved here from optimus-grid's `EventTracker`).
- `telemetry` option on `generateText`, `streamText` and `generateObject`: passed to the AI SDK as is.
- Per-call budget enforcement via `budget: { enforcer, agentName?, projectedTokens?, projectedCostUsd? }` on `generateText`, `streamText` and `generateObject`: reserves capacity before the first model call (throwing `BudgetExceededError` when exhausted), stops tool loops once the agent or session budget runs out, and settles actual usage (or releases on zero-token failure) when the call or stream finishes. `loopSpend(steps, costTracker)` is exported from `adonis-ai-kit/budget`.
- `budget.enforce` option in `AiConfig` (default `false`): stops tool loops after the step that crosses `maxTokensPerRequest` or `maxCostPerRequestUsd`.
- `adonis-ai-kit/lucid`: `LucidConversationStore` (optional `@adonisjs/lucid` `^22.0.0` peer dependency), a durable `ConversationStore` for PostgreSQL and SQLite with transactional `expectedVersion` compare-and-set and cursor pagination. `node ace configure adonis-ai-kit` now offers to publish the `ai_conversations` / `ai_conversation_messages` migration.

### Deprecated

- The positional form `new AiManager(config, logger, costTracker, ...)`. It keeps working; it will be removed in 2.0.

## [1.4.0] - 2026-11-18

### Added

- `node ace add adonis-ai-kit` and `node ace configure adonis-ai-kit`: a `configure` hook (exported from the package entry) registers the provider and the Ace commands in `adonisrc.ts`, defines `OPENAI_API_KEY` in `.env` and `ANTHROPIC_API_KEY` validation in `start/env.ts`, and creates `config/ai.ts` from a stub. An existing `config/ai.ts` is kept.
- `LanguageModelFactory` option `fetch`: the transport for provider HTTP requests (for example an undici `fetch` with a proxy `dispatcher`). The timeout and request logging wrap it. Default: the global `fetch`.
- `ModelsDevSource` option `fetch`: the transport for the models.dev download. Default: the global `fetch`.
- `acp.env` option on `LanguageModelFactory`: extra environment variables for every ACP agent process (for example `HTTPS_PROXY`). They are merged on top of the allowlist, or on top of the full environment with `inheritEnv`.
- `billing_error` error class: HTTP `402` is now classified as `billing_error` (was `unknown`), with the message "API billing problem — check account balance". It stays `fatal`, as `auth_error` does.
- `ModelChainOptions.alsoFallBackOn`: error classes that move `runModelChain` on to the next entry although they are `fatal`. They do not count against the circuit breaker. Without it, `runModelChain` behaves as before.
- `CREDENTIAL_ERROR_CLASSES` (`auth_error`, `billing_error`), exported from `adonis-ai-kit` and `adonis-ai-kit/models`.
- `fallbackOnCredentialErrors` option on model-chain calls and in `AiConfig` (default `true`).
- `budget.sink` and `budget.maxRecords` in `AiConfig`: the manager passes them to the `CostTracker` it creates, so cost records can be persisted and memory bounded from `config/ai.ts`. The sink may be async; it is never awaited, and a throw or a rejection is logged with `warn`. `CostTrackerOptions.sink` accepts an async function too.
- `normalizeUsage`, `sumUsage` and `EMPTY_USAGE` are exported from `adonis-ai-kit`.
- `TOOL_PERMISSION` and `permissionMarkOf` (from `adonis-ai-kit` and `adonis-ai-kit/guard`): `ToolRegistry.getToolsWithApprovals()` puts the permission it resolved on a copy of each tool it returns (an MCP tool excepted). `AiManager` reads it: an entry in `toolPermissions`, then the mark, then `deny` for an MCP tool, then `allow`. `AgentRunner` lets a mark tighten its default, never loosen it, so a runner that denies by default (a sub-agent) still drops tools its manifest does not list. `getToolsForAgent()` and `getToolsByList()` put no mark: their wrapper already enforces the permission.

### Changed

- The README is now a short quickstart that links to the guide in `docs/guide/`. The guide has a workflow (`.github/workflows/docs.yml`) that builds it and deploys it to GitHub Pages from `main`. `SECURITY.md` and `CONTRIBUTING.md` are new.
- `zod` is now a peer dependency (`^3.25.76 || ^4.1.8`) instead of a dependency, so your schemas and the package share one copy. Apps that use `ai` 7 already have it installed.
- Model chains (`models: [...]`) now move on to the next entry after a `401`, `403` or `402`, so a revoked user key falls back to the team key. Before, these were thrown at once. The entry's circuit breaker is not affected. Nothing moves on after a tool has run, a failure on the last entry is thrown as is, an ACP agent never falls back on a credential error, and the provider cascade is unchanged. To restore the earlier behaviour, set `fallbackOnCredentialErrors: false` on the call, or in the config for every call.
- Node.js 24 is now the minimum (`engines.node >=24.0.0`), matching `@adonisjs/core` 7. CI runs on Node 24 and 26, on Ubuntu and Windows.

### Deprecated

- `AiConfig.logging` is not used and is marked `@deprecated`; it will be removed in 2.0.

### Fixed

- `make:ai-agent` now checks its input before it writes code: the name must match `/^[A-Za-z][A-Za-z0-9]*$/`, `--provider` and `--model` must match `/^[\w./:@-]+$/`, and `--max-tokens` must be a positive integer; otherwise it logs an error and exits with code 1 without creating a file. Before, a name such as `../x` chose the file path and a quote in `--provider` was written into the generated TypeScript. The template moved to `stubs/make/agent.stub` (generated through `codemods.makeUsingStub`, so an app can override it). The command also no longer fails with `Missing value for option "provider"` when `--provider` or `--model` is left out. Its description and `docs/guide/cli.md` now say that it scaffolds a wrapper class around the `ai` service, not an agent manifest.
- The error classifier no longer reads `max_tokens` in a `400` message as a too-long prompt: `400 "max_tokens must be <= 8192"` is now `invalid_request` (fatal) instead of `prompt_too_long` (retryable). The hints are now `too long`, `context length`, `context window` and `maximum context`. A message-only error (no status) is checked against the same hints. For a no-output error, the upstream status is matched as a whole word (`401`, `403`, `429`, `500`, `502`, `503`), so a message such as `took 1500ms` stays `no_output_generated` instead of `server_error`.
- `CircuitBreaker` no longer grows without limit. It tracks at most `maxKeys` keys (new option, default `10000`) and drops the least recently used key that is closed, has no failures and has no probe in flight; an open or half-open key is never dropped. This matters in model chains, where the breaker key includes the user's credential key. `getState`, `isAvailable` and `getStats` on an unknown key no longer create an entry.
- ACP agents start on Windows: a command that is not an `.exe` (an npm `.cmd` shim such as `claude-code-acp`, or a bare name) is run through `cmd.exe /c`, because Node refuses to spawn batch files without a shell and does not resolve bare names. On Linux and macOS the command runs as before. `resolvePlatformCommand(command, args, platform?)` is exported from `adonis-ai-kit/acp`.
- An `AcpDriver` created with a prebuilt `runtime` now merges its `config.env` into the agent environment (on top of `runtime.env`, the same order as without a prebuilt runtime). Before, `config.env` was ignored on that path. Code that sets `config.env` together with `runtime` will see those variables reach the agent. This is what makes `acp.env` work for agents started from `buildAcpRuntimeConfig`.
- An `ask` tool from `ToolRegistry.getToolsWithApprovals()` passed to `AiManager` without `toolPermissions` no longer runs without approval: the tool carries its permission, so a resumable run pauses at it.

## [1.3.0] - 2026-11-02

### Changed

- Skill files: frontmatter is no longer sent to the model. A `---` block at the top of a skill file is read (`description`, and `name` for a warning on mismatch) and removed from the body in both modes. Without a description, the first `# heading` is used as one. A skill file over 256 KB is skipped with a warning in both modes; before, it loaded in full. A file without frontmatter loads byte-identically.
- A retryable ACP failure during a run now throws `AcpCallFailedError` (code `E_AI_ACP_CALL_FAILED`, `sideEffectsPossible: true`) instead of the agent's own error. The original error is in `original`. It is not classified as retryable (`classifyErrorClass` returns `unknown` for it, since its message quotes the agent's error, which may say "timeout"), so the caller decides whether to retry through the agent, use another model, or cancel. The same error is thrown in a `driver: 'acp'` cascade, as in a model chain. One thrown by a tool (a sub-agent running an ACP agent, for example) stops the run after the step, so the model cannot start the agent again, and the call throws it.
- Fallback is now refused after provider-executed tool calls and after a retryable ACP failure. A provider-executed tool call (for example a server-side web search) counts as a side effect, as does a call to an ACP agent that started; a retryable ACP failure (timeout, overload, network) is thrown as `AcpCallFailedError` instead of moving to the next model. Missing ACP packages and config errors still fall back. Unknown tools (`invalid` calls) do not count, since they never ran.
- Tokens consumed by a failed attempt, from its finished steps (or from a `NoObjectGeneratedError`), are recorded in the cost tracker with `metadata.failed: true` and the error class. A stream that fails after it started records the usage of its finished steps.
- `AiManager` passes `onStepEnd` to the AI SDK instead of the deprecated `onStepFinish`. The `onStepFinish` option keeps working and runs after the side-effect check.
- The `ai` peer and dev dependency range is `^7.0.137` (it was `^7.0.0`).
- New `attemptSideEffectHooks()` export from `adonis-ai-kit/models` for code that calls the AI SDK directly: it returns the `onToolExecutionStart` and `onStepEnd` hooks that mark a side effect.

### Added

- Resumable approvals: `approvals: 'resumable'` on `generateText` / `streamText` (or `AiConfig.approvals.mode`) stops the run at an `ask` tool. The result has `status: 'awaiting-approval'` and `pendingApprovals`; `ai.conversations.resolveApprovals(id, owner, decisions, callOptions)` and `ai.conversations.resume(id, owner, callOptions)` continue it, also after a restart. Requests are signed with the AI SDK's HMAC (`experimental_toolApprovalSecret`, `approvals.secret`, at least 32 bytes; wrap it with `approvalSecret()` so it does not show in logs or JSON). A changed or unsigned request throws `ApprovalSignatureError` (`E_AI_APPROVAL_INVALID`), and the step is closed with a denial. An unknown or replayed id is `ApprovalNotFoundError`; a partial set of decisions is `ApprovalIncompleteError`. An approved tool runs at most once: its decision and "executing" mark are stored before it runs, and a retry uses the stored result. Expired approvals (`approvals.ttlMs`, default 24 hours) are denied (`expiredApprovalIds`). `resumable` needs a durable conversation store. `ToolRegistry.getToolsWithApprovals()` returns the tools with their `user-approval` / `not-applicable` statuses and their `toolPermissions`; pass the permissions to `AiManager` with the tools, because without them a non-MCP tool is read as `allow` and an `ask` tool would run without approval. A call's own `messages` (also `generateObject`'s) may not contain `tool-approval-request` or `tool-approval-response` parts (`E_AI_APPROVAL_REPLAY`), in either mode, because a copied signed approval could run its tool in another conversation; a message list taken from `responseMessages` of a step that asked for approval cannot be sent back as `messages`: continue a `resumable` step with a conversation and `resolveApprovals`. `prompt` must be a string (`E_AI_INVALID_ARGUMENT`); the AI SDK accepts a message list there, which would skip that check. An approved streaming tool runs once and the model gets its last chunk. `E_AI_APPROVAL_*` errors are fatal: they never move a call to another model.
- Conversations (`adonis-ai-kit/conversations`): `ai.conversations` (`start(owner)`, `get`, `list`, `delete`) and the `conversation: { id, owner, prepareHistory? }` option of `generateText` / `streamText` (also through `AgentRunner`). A turn is stored after the model answered, with a version check (`ConversationConflictError`); a failed or aborted call stores nothing. The owner is checked by the kit on every call: a foreign owner gets `E_AI_CONVERSATION_NOT_FOUND`, the same as an unknown id, and the model is not called. The `ConversationStore` port has an in-memory default (`durable: false`); `conversationStoreContract()` from `adonis-ai-kit/testing` checks an application adapter. `GenerateTextResult.responseMessages` and `conversation` are new fields.
- Sub-agents: `agentAsTool(runner, { toolGuard, spend, maxDepth })` from `adonis-ai-kit/agents` calls an agent as a tool of another agent. The sub-agent receives only the task, offers only the tools its manifest allows (deny by default), and cannot run an `ask` tool: the parent's call fails with `E_AI_SUBAGENT_APPROVAL_REQUIRED`. Failures reach the parent as `E_AI_SUBAGENT_FAILED`; an `AcpCallFailedError` stops the parent run, so the model cannot start the agent again (in `streamText` the run stops but the stream does not error). `SubAgentSpend` and `stopOnBudget(..., { extra })` count sub-agent spend in the parent's budget. Nesting is limited to `maxDepth` (default 1, `E_AI_SUBAGENT_DEPTH`); a `primary` agent is refused (`E_AI_CONFIG_ERROR`).
- Skills on demand: agent manifest `skillLoading: 'eager' | 'on-demand'` (default `eager`; `AgentRunnerOptions.skillLoading` overrides it). In `on-demand` the system prompt lists skill names and descriptions, and a `loadSkill` tool returns a skill body as a tool result. `createLoadSkillTool()` and `LOAD_SKILL_TOOL` are exported from `adonis-ai-kit/agents`.
- Call options on `generateText` / `streamText` (AI SDK v7 primitives): `prepareStep` (per-step control; its `model` is ignored with a warning, `AgentRunner` also drops any `instructions` or `system` it returns), `activeTools`, `providerOptions`, `repairToolCall` (passed through; the AI SDK already lists the allowed tool names in its error), `promptCache` (Anthropic `cacheControl` markers on the system prompt and on the last tool in name order, with the TTL rules validated before the call) and `jsonRecovery` (strips prose around the JSON answer with `schema`; off by default).
- `stopOnBudget({ maxTokens, maxCostUsd }, costTracker)` in `adonis-ai-kit/budget`: a `stopWhen` condition that ends the tool loop after the step that exceeds a token or cost limit.
- `extractFirstJsonValue(text)` export.
- `adonis-ai-kit/testing` subpath export: `fakeModel()` (scripted answers for `generateText` and `streamText`, recorded calls, assertions on prompts, offered tools and provider options), `fakeTools()` (recorded tool executions), `fakeApiError()`, `fakeProvider()`, `fakeLanguageModels()` and `fakeResolver()`. The fakes replace the model, so fallback, the circuit breaker, guards and cost tracking run as in production.
- MCP servers as tools (`adonis-ai-kit/mcp`, `ai.mcp.registerTools(ai.getToolRegistry())`): stdio and remote HTTP/SSE servers through `@ai-sdk/mcp` (new optional peer dependency `^2.0.0`; without it, `E_AI_MISSING_DEPENDENCY`). Tools are registered in `ToolRegistry` without a permission, so they are denied until the agent matrix, the per-call permissions or `toolPermissions` allow them. Names are `mcp__<server>__<tool>` (a name over 64 characters is refused, not cut). `servers.<key>.tools`, `describe`, `pins` (from `ai.mcp.fingerprint()`) and `requirePins` filter and pin the tools. `AiManager` and `AgentRunner` deny an MCP tool that has no permission, even when it is passed directly. Resources, prompts, elicitation, sampling and OAuth are not supported.
  - Server text is untrusted. The description is prefixed with the server, capped at 1024 characters and loses control characters and every default-ignorable code point, every format character (Unicode category `Cf`) and every noncharacter. That covers bidi and zero-width marks and controls, every variation selector (VS1–VS256), the Hangul fillers and the tag characters. The price is some visible text: for example the zero-width joiner and non-joiner (some emoji sequences and Persian text lose a character), the emoji presentation selectors VS15 and VS16, the Mongolian free variation selectors and vowel separator (U+180E), the combining grapheme joiner (U+034F), the Syriac abbreviation mark (U+070F), Arabic number signs, pound and piastre marks (U+0890–0891) and end-of-ayah marks, Khmer inherent vowels, the shorthand format controls (U+1BCA0–1BCA3), and some Egyptian, Kaithi and musical format controls; the interlinear annotation marks (U+FFF9–FFFB) and the invisible math operators (U+2061–2064) go too. Not removed: private-use characters, the Braille blank (U+2800), the Khitan filler (U+16FE4) and lone surrogates. C0 and C1 controls, tabs, line breaks and U+2028/U+2029 are cleaned only in descriptions (controls removed, the others turned into spaces); outside descriptions (property names and other schema text) they are kept.
  - Input schema: a `description` is cleaned and capped the same way where it is a schema keyword (a property schema, `items`, `anyOf` and so on), not inside data keywords (`default`, `enum`, `const`, `examples`, `x-…`). All other text (`title`, `enum`, `const`, `default`, `examples`, `pattern`, `$comment`, property names, other strings and keys) is only checked for invisible characters: C0 and C1 controls, tabs, line breaks and U+2028/U+2029 are kept there, and the text is not length-capped. An invisible character anywhere outside descriptions (a title, enum value, pattern, default, key or property name) refuses the tool: it is not registered (warning), and there is no override, since the `describe` option replaces only the tool description. A tool is also not registered when a value in its schema is inside more than 64 nested JSON levels (each object or array is one level; a nested property takes two, so about 30 nested properties), or when a `description` in a schema is not a string. The walk follows the schema structure, so a property may be named `description` (also with a boolean schema), and `default`, `const`, `enum` and `examples` may hold a `description` key.
  - A tool refused in one of these ways does not stop the others. If a tool fails to register for another reason, the tools before it stay registered, the rest of that server's tools are not registered, and the servers after it are not affected. A server that fails to connect or list is skipped with a warning.
  - Connections: two `registerTools` calls at once share one connection (one child process). A server that stops answering `listTools` is closed by the next `registerTools()`, which warns; the call after that connects it again and registers its tools on the new connection. The same holds after `close()`, in the same registry. A pinned tool whose definition changed is not registered; if it was registered before, on the same connection or before a reconnect, its registration is replaced by one with the same name that refuses every call (`PolicyViolationError`: changed since it was pinned), so the changed tool never runs. It is refused until the server offers the pinned definition again or the pin is updated (a new `McpTools` with the new pin needs a new registry). If after a reconnect a new definition is refused for another reason (a schema that cannot be cleaned), the earlier registration stays and the warning says so; it is still bound to the closed connection, so its calls fail. There is no way to unregister a tool, and no automatic reconnect after a failed call. `ai.shutdown()` closes the clients. One `McpTools` instance serves one `ToolRegistry`: it remembers what it registered, so a second registry used with the same instance is not populated.
- `LanguageModelSource` interface: `AiConfig.languageModels` accepts any object with `create(model)` and `shutdown()`. `LanguageModelFactory` already satisfies it.

### Fixed

Only defects that were in v1.2.1 are listed here.

- A streaming tool (`async function*`) did not run when a `toolGuard` or an `ask` permission wrapped it: `ToolRegistry.wrapTool` returned the generator object, and the model got that. It runs now, once, and the model gets its last chunk. On these paths the intermediate chunks are not shown; a streaming tool without a wrapper still streams them. Only a stream the tool returns directly is drained: a tool declared `async` that returns an object which happens to be an async iterable (a database cursor, for example) gives the model that object, with or without a wrapper, as the AI SDK does.
- Skills: a skill file that is a symlink to a file outside the skills directory is not loaded. The file is read from the resolved path that was checked, which narrows the race between the check and the read; it does not close it, since a file replaced by a link after the check is still followed. A path that cannot be resolved is logged with its error. A skills or agent configs directory at a drive or filesystem root is searched too; it was refused before.

## [1.2.1] - 2026-10-29

### Added

- Built-in pricing for `gpt-6-sol`, `gpt-6-astra`, `gpt-6-luna`, `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`, `claude-fable-5-1`, `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `gemini-3.5-flash`, `gemini-3.5-flash-lite` and `gpt-oss-120b`, including OpenAI cache-write prices.
- The built-in fallback catalog (used when models.dev cannot be reached) lists `gpt-6-sol`, `claude-sonnet-5-5`, `gemini-3.5-flash` and `openai/gpt-oss-120b`.

### Changed

- The built-in SDK drivers' default model (used when the provider config sets no `defaultModel`) moved off retired IDs: OpenAI `gpt-4o` -> `gpt-6-sol`, Anthropic `claude-3-7-sonnet-latest` -> `claude-sonnet-5-5`, Google/Gemini `gemini-2.5-flash` -> `gemini-3.5-flash`, Groq `llama-3.3-70b-versatile` -> `openai/gpt-oss-120b`. Set `defaultModel` in the provider config to pin a model.
- Model prices come from models.dev at runtime (`catalog.autoPricing`, on by default) and take priority over the built-in pricing table. The table and the fallback catalog are checked against models.dev (snapshot 2026-10-29) and used when models.dev has no price. A model priced nowhere costs $0 with a one-time warning; set its price with `CostTracker.setPricing()`.
- Internal structure split into smaller functions, with no behavior change.

### Fixed

- A provider with no `defaultModel` got the literal model name `"default"` on the main call path, so the request did not use the driver's default model. The driver's default is now used, and cost tracking, the circuit breaker key and the reported `model` use its name.

## [1.2.0] - 2026-10-22

Includes the work previously staged as the 1.3.0 and 1.4.0 candidates, which were never published.

### Added

- `adonis-ai-kit/models` subpath export:
  - Types and helpers: `ResolvedModel`, `parseModelRef`, `modelKeyFor`, `breakerKeyFor`, `PROTOCOL_TO_NPM`, `resolveProviderNpm`.
  - `ProviderFactory`, `BUILTIN_PROVIDER_EXPORTS` and `ProviderFactoryRegistry` (lazy import of known AI SDK provider packages, plus `register()` for custom ones).
  - `LanguageModelFactory`: 180 s fetch timeout, secret-header redaction in logs, ACP models through `AcpDriver`, and `shutdown()`.
  - `ModelResolver` and `CatalogModelResolver`.
  - `buildChainCandidates`, `runModelChain` and `FallbackEvent` for running a call over an ordered model chain with per-credential circuit breakers.
- `AcpDriverDeps.runtime`: a prebuilt runtime config for the ACP driver.
- `AiManager` call options:
  - `schema` (structured `output` on `generateText` and `streamText`), `stopWhen`, `maxRetries`, `onStepFinish`.
  - `models` and `onFallback` to run a call over a dynamic model chain.
- `AiConfig.resolver` and `AiConfig.languageModels`.
- Optional `peerDependencies` for the AI SDK provider packages.
- `LanguageModelFactory` options `acp.inheritEnv` (pass the full server environment to agents) and `acp.shareDriver` (set to `false` to give every model its own driver and agent process).
- Single `Logger` type shared by all modules (`LoggerContract` stays as a deprecated alias).
- `ErrorClassification.errorClass` and `ErrorClassification.countsAsFailure`, plus the `countsAsBreakerFailure()` helper.
- `CircuitBreaker.acquire()` returning a `BreakerPermit`, and `CircuitBreaker.resetAll()`.
- `ToolAccessOptions.permissions` for per-call tool permissions.
- ACP: `AcpAgentConfig.credentialEnv` and `buildAcpRuntimeConfig(agentId, options)` with `projectMcpPath` (the positional form keeps working).
- Error taxonomy exported from the package root: `ErrorClass` (11 classes), `classifyErrorClass()`, `isRetryableError()` and `getUserFriendlyMessage()`.
- Replaceable ACP agent registry: `registerAcpAgent()`, `setAcpAgents()` and `resetAcpAgents()`, so an application can point an agent at the binary installed on the machine.
- Catalog option `injectSystemProviders` (default `true`) to turn off the automatic injection of openai/anthropic/google; superseded within this release by `systemProviders` and kept as a deprecated alias.
- Catalog: `systemProviders: { fallback, acp }` option (also available as `CatalogConfig.systemProviders`) to inject fallback and ACP providers independently.

### Changed

- Optional provider peer dependencies accept any version.
- Behavior changes to be aware of:
  - `prompt_too_long` and `no_output_generated` errors now fall back to the next provider but never open the circuit breaker.
  - Errors recognised only through `isRetryable === true` fall back, but no longer count against the circuit breaker.
  - `ErrorClassification` gained two required fields (`errorClass`, `countsAsFailure`). This only affects code that constructs the interface itself.
  - `dist/` is no longer tracked in git (it is still built and shipped in the npm package).

### Deprecated

- `injectSystemProviders` (added earlier in this release, then superseded by `systemProviders`) — use `systemProviders`.
- The `sourcecraft` and `freebuff` default ACP agents — they will be removed from the defaults in 2.0; register them with `registerAcpAgent()`.
- `LoggerContract` — use `Logger`.

### Fixed

- `ToolDefinition.description` accepts the AI SDK v7 tool description type (string or function); the confirmation action falls back to the tool name.
- One error taxonomy now drives both fallback and circuit-breaker decisions.
- HTTP status codes are found in `status`, `response.status`, nested `cause` and `lastError` (AI SDK `RetryError`).
- HTTP 409 and 425 are classified as `overloaded`.
- ACP agents registered with `setAcpAgents()`/`registerAcpAgent()` without `credentialEnv` inherit the built-in agent's credentials for the same id; `credentialEnv: []` opts out.
- `CircuitBreaker.execute()` frees its probe slot even if `isFailure` throws.
- Model chains fall through to the next candidate on missing provider packages, config errors and open breakers (without counting against the breaker), and reject a missing resolver up front.
- Rejections of an async `onFallback` handler are caught and logged.
- ACP models in `AiManager` chains use its `ConfirmationService`.
- `AcpDriver` blanks `process.env` keys that are missing from a custom env source.
- `LanguageModelFactory` with `acp.shareDriver: false` no longer retains a driver per call: the driver is released when its call ends.

### Notes

- An exhausted `models` chain rethrows the last error (or `ProviderUnavailableError` if no candidate could be attempted), unlike the provider cascade, which throws `CascadingFallbackError`.

### Development

- Japa test harness.

## [1.1.0]

Initial public release.
