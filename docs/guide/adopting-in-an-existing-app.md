---
description: "Migration recipe for moving an existing AdonisJS app's AI code onto adonis-ai-kit: provider, config, approvals, Lucid, queue, Transmit."
---

# Adopting `adonis-ai-kit` in an existing AdonisJS app

This is a migration recipe for moving app-level AI code onto `adonis-ai-kit`. It is documentation
only: the kit repo never edits your application; the actual cleanup is app-owned and happens in
your repository.

The rule is additive: replace app-level duplicates with the kit equivalent, keep app-only
services (Redis, session, shield, cors, inertia, react/vite, domain services, a custom hooks
engine, an LLM proxy, an iteration controller, the frontend), and keep your app facade if it is
still useful.

## 1. Install and register the kit

```bash
npm install adonis-ai-kit
node ace configure adonis-ai-kit
# or, to install and configure in one step:
node ace add adonis-ai-kit
```

`configure` registers the provider and commands, defines the env variables, creates
`config/ai.ts` (an existing file is kept), and adds `./config/ai.ts` to `metaFiles` with
`reloadServer: true` (idempotently). When `resources/agent-configs` or `resources/agent-skills`
exist, it also adds their patterns with `reloadServer: true`. Re-run
`node ace configure adonis-ai-kit` after creating either directory so HMR picks up agent
manifest changes. The resulting `adonisrc.ts` contains:

```ts
// adonisrc.ts
import { defineConfig } from '@adonisjs/core/app'

export default defineConfig({
  commands: [
    // ...
    () => import('adonis-ai-kit/commands'),
  ],
  providers: [
    // ...
    () => import('adonis-ai-kit/providers/ai_provider'),
  ],
  metaFiles: [
    {
      pattern: './config/ai.ts',
      reloadServer: true,
    },
    // only when resources/agent-configs exists
    { pattern: './resources/agent-configs/**/*.md', reloadServer: true },
    // only when resources/agent-skills exists
    { pattern: './resources/agent-skills/**/*', reloadServer: true },
  ],
})
```

Do not register an `@adonisjs/queue` or `@adonisjs/transmit` provider *inside* the kit: those
providers stay app-owned (`@adonisjs/queue/queue_provider`,
`@adonisjs/transmit/transmit_provider`).

## 2. `config/ai.ts` (no `app.env`, no `secret()`)

Environment values come from `@adonisjs/env` (`import env from '#start/env'`; `env.get(...)`).
In AdonisJS 7 there is no `app.env` and no `secret()` helper.

```ts
// start/env.ts
import { Env } from '@adonisjs/core/env'

export default await Env.create(new URL('../', import.meta.url), {
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
  OPENAI_API_KEY: Env.schema.string.optional(),
  ANTHROPIC_API_KEY: Env.schema.string.optional(),
  AI_APPROVAL_SECRET: Env.schema.string.optional(),
})
```

```ts
// config/ai.ts
import env from '#start/env'
import { defineConfig } from 'adonis-ai-kit'

export default defineConfig({
  default: 'openai',
  providers: {
    openai: {
      driver: 'openai',
      apiKey: env.get('OPENAI_API_KEY'),
      defaultModel: 'gpt-6-sol',
    },
    anthropic: {
      driver: 'anthropic',
      apiKey: env.get('ANTHROPIC_API_KEY'),
      defaultModel: 'claude-sonnet-5-5',
    },
  },

  // HMAC key for approval requests. Optional in `blocking` mode, required for `resumable`.
  // Keep it in `.env` only; at least 32 bytes (APPROVAL_SECRET_MIN_BYTES).
  approvals: {
    secret: env.get('AI_APPROVAL_SECRET'),
    mode: 'blocking', // 'resumable' needs a durable ConversationStore + approvals.secret
  },

  // Durable history (requires @adonisjs/lucid). `store: 'lucid'` + `durable: true`.
  conversations: {
    durable: true,
    store: 'lucid',
    connection: 'main',
    conversationsTable: 'ai_conversations',
    messagesTable: 'ai_conversation_messages',
  },
})
```

- `AI_APPROVAL_SECRET` is optional; when set it must be **>= 32 bytes**. Generate one with
  `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"` and never
  commit it. `approvalsSecretFromEnv(env, 'AI_APPROVAL_SECRET', 'APP_KEY')` from
  `adonis-ai-kit/adonis` returns an `ApprovalSecret` (it falls back to `APP_KEY`).
- `approvals.mode` defaults to `blocking`; `resumable` requires `approvals.secret` and a durable
  store (or `approvals.allowVolatileStore` in tests/dev).
- Secrets are redacted (`ApprovalSecret`, `redactSecret`, `serializeAs`); never log a key.

## 3. Optional peer packages

Install only what the app uses. The kit is lazy: a missing optional peer is a no-op (or a clear
error when an operation really needs it), never a boot failure.

| Package | Enables | App-owned setup |
| --- | --- | --- |
| `@adonisjs/lucid` | durable conversations, `LucidCostSink`, BYOK tables | `node ace configure @adonisjs/lucid`; `node ace ai:migrate` or `node ace migration:run` |
| `@adonisjs/queue` | `RunAgentJob`, `ResumeApprovalsJob`, scheduler | register `@adonisjs/queue/queue_provider` + `@adonisjs/queue/commands`; run `node ace queue:work` (no `scheduler:run` in 0.7) |
| `@adonisjs/transmit` | realtime event forwarding | register `@adonisjs/transmit/transmit_provider`; `transmit.registerRoutes(...)` in `start/routes` |
| `@adonisjs/auth` | per-request scoping, BYOK owner | register the auth provider; `initialize_auth_middleware` in `start/kernel.ts` |
| `@adonisjs/env` | `env.get` in `config/ai.ts` | already part of a standard AdonisJS 7 app |

## 4. Mapping: app-level duplicate -> kit

| Your app (before) | Kit replacement | Notes |
| --- | --- | --- |
| A custom `CircuitBreaker` | `CircuitBreaker` (`adonis-ai-kit`) | Same class semantics; share one instance through `AiManager` options. |
| A custom `CostTracker` | `CostTracker` | `CostTracker.sink` accepts a `CostSink`/`LucidCostSink`; `maxRecords`, `enforce` preserved. |
| A custom `ConfirmationService` | `ConfirmationService` | Approvals are kit-owned; no cross-process duplicate. |
| A custom `EventTracker` | `EventBuffer` / `transmitObserver` | Buffer events, then forward via `adonisTransmitObserver` or the emitter. |
| A breaker manager wrapping the breaker | `CircuitBreaker` / `CircuitBreaker.resetAll` | One shared breaker per credential key (`breakerKeyFor`). |
| An `AGENT_CONFIGS` registry | `AgentLoader` | Manifest-based agents; `ai.getAgentLoader()`, `invalidateCache()`. |
| A `circuit_breaker_manager` container key | `CircuitBreaker` resolved from the kit/AI manager | Remove the duplicate binding. |
| A custom fallback LLM service | kit fallback (`fallbackCascade`, `models` chain, `CascadingFallbackError`) | Precedence `provider`/`model`/`models` is preserved. |
| A custom models.dev loader | `CatalogModelResolver` / `ModelsDevSource` | `resolver: 'catalog'` wires them; `invalidateCache()` / `resetCache()`. |
| A custom LLM model factory | `LanguageModelFactory` | Builds SDK models from `ResolvedModel` entries. |
| A provider registry | `ProviderFactoryRegistry` | `resolveProviderNpm` for provider packages. |
| A custom tool registry | `ToolRegistry` | Permissions, MCP tools, guardrails. |
| App-specific tool hooks | `ActionGuard` | Tool hooks become guard rules; keep a custom hooks engine only if it does more. |
| Queue jobs that run agents | `RegisterAiJobs` / `RunAgentJob` (and `ResumeApprovalsJob`) | `AiProvider.start()` registers them when `@adonisjs/queue` is installed. |
| Custom realtime event forwarding | `adonisTransmitObserver` / `registerAiTransmitRoutes` | Do not replace `response.streamAI`. |
| A BYOK/config service | `selectLlmChainForUser` / `DbLlmConfigService` / `ScopedAiMiddleware` | `ctx.containerResolver.make('ai')`; root `'ai'` untouched. |

Keep your app facade if controllers depend on it: re-export `AiManager` / `ScopedAiManager`
methods instead of re-implementing them.

### App helper -> kit API

**Event buffer.** An app event tracker with a bounded queue, counters and `attachSink`
is `EventBuffer` from `adonis-ai-kit/events`:

```ts
import { EventBuffer } from 'adonis-ai-kit/events'

const buffer = new EventBuffer<AnalysisEvent>({ logger })
buffer.emit(event)
buffer.attachSink({ emit: (event) => broadcaster.send(event) })
buffer.getCount('analysis_failed') // per-type counter
```

**models.dev metadata.** Reading `headers` or limits yourself is `findModel` in `adonis-ai-kit/catalog`:

```ts
import { findModel } from 'adonis-ai-kit/catalog'

const model = await findModel('openai', 'gpt-6-sol') // ModelCatalogEntry | undefined
const headers = model?.headers
```

**Model test.** Probing a provider with your own client is `ai.testModel` (or `testLanguageModel`):

```ts
const ai = await ctx.containerResolver.make('ai')
const result = await ai.testModel('openai/gpt-6-sol') // { ok, provider, model, latencyMs, response?, errorClass?, safeMessage? }
```

**Thin wrappers.** Keep only domain fields in the app; subclass or compose the kit
class: `CostTracker` (`adonis-ai-kit/budget`), `ConfirmationService` (`adonis-ai-kit/guard`),
`AgentLoader` (`adonis-ai-kit/agents`).

## 5. Provider cleanup

### Queue-jobs provider / runtime-services provider

Replace the AI duplicates with the kit provider, and let the app own the queue provider:

```ts
// adonisrc.ts
providers: [
  () => import('@adonisjs/queue/queue_provider'),       // app-owned, only if using @adonisjs/queue
  () => import('adonis-ai-kit/providers/ai_provider'),  // kit AI services + AI jobs
  () => import('#providers/runtime_services_provider'), // app-only services (Redis, etc.)
]
```

A queue-jobs provider that keeps a manual `Locator.register(...)` list can drop its AI entries:
`AiProvider.start()` calls `RegisterAiJobs(app)`, which registers `RunAgentJob` and
`ResumeApprovalsJob` when `@adonisjs/queue` is installed (no-op otherwise, skipped in `warmup`).
Keep app-specific jobs there:

```ts
// app/providers/queue_jobs_provider.ts - only app-specific jobs remain
import { Locator } from '@adonisjs/queue'
import { MyReportJob } from '#jobs/my_report_job'

Locator.register('MyReportJob', MyReportJob)
```

### Runtime-services provider

Keep it for app-only services. Remove AI bindings it duplicated (`circuit_breaker_manager`,
`cost_tracker`, `confirmation_service`, ...): `AiProvider` binds `'ai'`, and `'ai.userModels'`
is a conditional binding when `lucid.db` exists. If the provider only existed for AI services,
delete it.

## 6. HTTP, realtime, and scheduler wiring

### `response.streamAI`

The provider installs the macro in `boot()`. Keep using it; no app duplicate:

```ts
// app/controllers/chat_controller.ts
return response.streamAI(stream, { event: 'message' })
```

### Transmit routes: `start/routes`, not `registerRoutes(router)`

The first argument of `@adonisjs/transmit` `registerRoutes` is a **route modifier**, not a
router. Register it in app-owned `start/routes` (not `start/transmit`):

```ts
// start/routes.ts
import transmit from '@adonisjs/transmit/services/main'

transmit.registerRoutes((route) => {
  route.middleware('auth')
})
```

`@adonisjs/transmit/services/main` is the only transmit import; the app owns the provider and
the `start/transmit` preload if it has one.

### Scheduler: `Job.schedule(...).cron(...).run()`

`@adonisjs/queue` 0.7 has no separate scheduler-run command: `queue:work` runs the scheduler and
the worker. Use the kit `start/scheduler` stub (or equivalent):

```ts
// start/scheduler.ts
import { RunAgentJob } from 'adonis-ai-kit/queue'

await RunAgentJob.schedule({ prompt: 'Daily digest', agentName: 'digest' })
  .id('ai-daily-digest')
  .cron('0 9 * * *')
  .timezone('UTC')
  .run()
```

Generic jobs use the same builder: `Job.schedule(payload).cron('...').run()`.

### Auth middleware

`@adonisjs/auth` v10 has no root `middleware` export. Use
`@adonisjs/auth/initialize_auth_middleware`, then the scoped AI middleware:

```ts
// start/kernel.ts
server.use([
  () => import('@adonisjs/auth/initialize_auth_middleware'),
  () => import('#middleware/ai_scope_middleware'),
])
```

```ts
// app/middleware/ai_scope_middleware.ts
import type { HttpContext } from '@adonisjs/core/http'
import { ScopedAiMiddleware } from 'adonis-ai-kit/adonis'
import { selectLlmChainForUser } from 'adonis-ai-kit/lucid'

const scoped = new ScopedAiMiddleware({
  resolveModels: async (ctx, user) => {
    if (!user) return null
    const service = await ctx.containerResolver.make('ai.userModels')
    return selectLlmChainForUser(user.id, { service })
  },
})

export default class AiScopeMiddleware {
  handle(ctx: HttpContext, next: () => Promise<void>) {
    return scoped.handle(ctx, next)
  }
}
```

In controllers resolve the per-request manager (`ScopedAiManager`), never the root binding:

```ts
const ai = await ctx.containerResolver.make('ai')
```

## 7. Cleanup checklist

- [ ] `adonisrc.ts`: kit provider + commands, `./config/ai.ts` meta file, app queue/transmit/auth providers.
- [ ] `config/ai.ts`: `@adonisjs/env` `env.get`; `approvals.secret`/`approvals.mode`; `conversations` durable Lucid tables.
- [ ] `start/env.ts`: `AI_APPROVAL_SECRET` (`Env.schema.string.optional()`), provider keys.
- [ ] Delete app duplicates listed in the mapping table; keep your app facade if used.
- [ ] Queue-jobs provider: keep only app-specific `Locator.register(...)` calls.
- [ ] `start/routes`: `transmit.registerRoutes((route) => ...)`.
- [ ] `start/scheduler`: `Job.schedule(...).cron(...).run()`; run `node ace queue:work`.
- [ ] `start/kernel`: `initialize_auth_middleware` + scoped AI middleware.
- [ ] Run `node ace ai:test`, `node ace ai:sync-catalog`, `node ace ai:migrate`, `node ace migration:run`, `node ace queue:work`.

No `app.env`, no `secret()`, no `app.metaFiles`, no `app.errorHandler`, no
`container.swap('ai')`: use `app.rcFile.metaFiles`, `app.getMode()`, `app.getEnvironment()`, and
`container.bindValue('ai', ...)` + `restore`/`restoreAll` in tests.
