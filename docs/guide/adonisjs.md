---
description: "How adonis-ai-kit integrates with AdonisJS 7: service provider lifecycle, container access, application modes, and HMR safety."
---

# AdonisJS integration

`adonis-ai-kit` is an AdonisJS 7 (`@adonisjs/core ^7.0.0`) service provider. It stays additive:
nothing existing is renamed, and the kit never calls `container.swap(...)` on a string key.

## Service provider

The configure hook registers the provider:

```ts
// adonisrc.ts
export default defineConfig({
  providers: [
    // ...
    () => import('adonis-ai-kit/providers/ai_provider'),
  ],
})
```

`AiProvider` implements the AdonisJS `ContainerProviderContract` lifecycle:

| Hook | When | What it does |
| ---- | ---- | ------------ |
| `register()` | bindings are collected | `container.singleton('ai', ...)`. Reads `app.config.get('ai', { default: 'openai', providers: {} })`. Resolves `app.container.make('logger')` and `app.container.make('emitter')`. Builds `AiManager` with `emitterObserver`. `register()` itself opens nothing (no DB, queue, transmit, redis, routes, spawned processes); the `'ai'` factory wires Lucid conversations and the Transmit observer lazily when `'ai'` is resolved. |
| `boot()` | app boots | `registerResponseMacro()` (`response.streamAI`). When `transmit.registerRoutes === true`, also registers `@adonisjs/transmit` `__transmit/*` routes (explicit opt-in; skipped in `warmup`). |
| `start()` | after all providers booted, before preloads | Registers `app.terminating(...)` **once** so `shutdown()` runs on app termination. Registers **no routes**. Skips optional resource wiring in `warmup` mode. |
| `ready()` | app fully ready (preloads imported; HTTP server listening) | No-op. **Never called in `warmup` mode.** |
| `shutdown()` | graceful termination | `await this.manager?.shutdown()` (`AiManager.shutdown`); tolerates an unbuilt manager. **Not called in `warmup` mode.** |

The provider needs no app-owned preloads and registers nothing in `start/`. Routes belong in your app's
`start/routes`; the kit registers no routes by default - the only exception is the opt-in `__transmit/*` routes when
`transmit.registerRoutes === true` (see [Realtime Transmit](./transmit.md)).

## Container access

The `'ai'` key holds an `AiManager`. `@adonisjs/core` module augmentation keeps `ContainerBindings.ai`
and `EventsList` (`ai:call:started`, `ai:attempt:started`, `ai:step:finished`, `ai:fallback`,
`ai:call:completed`, `ai:call:failed`, `ai:breaker:state`).

```ts
import app from '@adonisjs/core/services/app' // or `@adonisjs/core/services/*`
const ai = await app.container.make('ai')
```

Use the additive helpers from `adonis-ai-kit/adonis` (also re-exported from `adonis-ai-kit`):

```ts
import {
  aiContainer,
  containerMake, containerHasBinding, containerBindValue, containerAlias, containerResolving,
  bindAi, restoreAi, resetAi, terminating,
} from 'adonis-ai-kit/adonis'

const container = aiContainer(app)                       // app.container
const db = containerHasBinding(app, 'lucid.db')           // 'lucid.db' where present
  ? await containerMake(app, 'lucid.db')                  // app.container.make(...)
  : undefined

containerBindValue(app, 'my.key', value)
containerAlias(app, 'my.alias', 'my.key')
containerResolving(app, 'my.key', (resolved) => { /* ... */ })

// override 'ai' (e.g. in tests) and restore:
await bindAi(app, fakeManager)                            // snapshot original, then container.bindValue('ai', ...)
await restoreAi(app)                                      // container.restore('ai'); restore original snapshot
await resetAi(app)                                        // restoreAi (pops one snapshot)

// run before app termination:
terminating(app, async () => { /* ... */ })               // app.terminating(cb)
```

### Available container keys

`containerMake(app, key)` / `containerHasBinding(app, key)` work with any AdonisJS binding key.
Where present, these optional services resolve:

`lucid.db`, `emitter`, `logger`, `transmit`, `auth.manager`, `queue.manager`, `redis`, `app`,
`router`, `migrator`, `ai`.

Services are also exposed by AdonisJS itself, usable directly when cleaner:
`@adonisjs/core/services/app`, `@adonisjs/core/services/*`, `@adonisjs/lucid/services/db`,
`@adonisjs/*/services/main`. Optional packages (`@adonisjs/lucid`, `@adonisjs/transmit`,
`@adonisjs/auth`, `@adonisjs/queue`, `@adonisjs/redis`) must be installed; check
`containerHasBinding(app, key)` first. AdonisJS app lifecycle hooks `app.terminating`, `app.ready`,
`app.booted`, `app.starting`, `app.terminated` are used directly.

> [!NOTE]
> `container.swap` is class-only in AdonisJS. For the string `'ai'` key use `bindAi` /
> `containerBindValue(app, 'ai', ...)` + `restoreAi`, never `container.swap('ai', ...)`.
>
> `bindAi`, `restoreAi` and `resetAi` are async. `bindAi` snapshots the original `'ai'`
> (whether it had a binding + its resolved value) before `container.bindValue('ai', ...)`;
> `restoreAi` / `resetAi` call `container.restore('ai')` (`container.restoreAll()` only as a
> fallback when `restore` is unavailable) and then restore the snapshot via
> `container.bindValue('ai', original)`. Snapshots nest: each `bindAi` is restored by one reset.
>
> **Residual no-public-unbind note:** on `@adonisjs/fold`, `container.restore` /
> `container.restoreAll` only clear swaps and `bindValue` has no public unbind. Restoring the
> original `'ai'` **value** via `container.bindValue('ai', original)` makes `make('ai')` return
> the original again; when `'ai'` had no original binding, a real fold container has no public
> API to remove the added `'ai'` entry. `container.swap` is class-only and never used on `'ai'`.

### Lazy logger

Modules that build LLM clients at import time load before AdonisJS binds `logger`.
`lazyLogger(app)` resolves `app.container.make('logger')` on every call instead of
capturing it once; a missing logger is a no-op.

```ts
import { lazyLogger } from 'adonis-ai-kit/adonis'

const log = lazyLogger(app, 'llm')
log.warn('provider slow')       // resolves the app logger now
log.child('openai').info('ok')  // logger.child('llm.openai') when supported
```

## Application mode

```ts
import { appMode, isWarmup, isTest, isConsole, isProduction } from 'adonis-ai-kit/adonis'

appMode(app)        // app.getMode(): 'run' | 'console' | 'repl' | 'test' | 'warmup'  (default 'run')
isWarmup(app)       // app.getMode() === 'warmup'
isTest(app)         // app.getMode() === 'test'
isConsole(app)      // app.getMode() === 'console'
isProduction(app)   // app.inProduction / app.nodeEnvironment === 'production'  (not app.env)
```

### `warmup` mode

On `app.getMode() === 'warmup'`, the app is inspected without opening resources. The provider
(and these helpers) guarantee **no DB / queue / transmit / redis connections, no routes, no
spawned processes**, and **`ready` / `shutdown` are not called**. Optional resource wiring is
skipped. `app.rcFile.metaFiles` is read from `app.rcFile` (not `app.metaFiles`), and
`app.errorHandler` is not used. `app.terminating`, `app.ready`, `app.booted`, `app.starting`,
`app.terminated` are used only when present.

## HMR & meta files

AdonisJS owns file watching. `node ace serve --hmr` watches the meta files declared in
`adonisrc.ts`, read from `app.rcFile.metaFiles` (`MetaFileNode { pattern, reloadServer }` from
`@adonisjs/application/types`) - **never `app.metaFiles`**. `configure` registers the kit config, and the
default AgentLoader directories when the app has them:

```ts
// adonisrc.ts (added by `node ace configure adonis-ai-kit`, idempotently)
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
```

An existing entry is kept untouched. `AI_AGENT_CONFIGS_META_FILE` and
`AI_AGENT_SKILLS_META_FILE` export these patterns; `AI_AGENT_META_FILES` exports both. The kit itself never calls
`node:fs.watch`; HMR is fully AdonisJS-owned. On reload the process restarts instead of
reopening resources in place: `AiProvider.start()` registers `app.terminating` once, so
`shutdown()` runs on termination, and `warmup` apps skip optional wiring. Agent manifests,
skills, and the models.dev catalog are re-read after a restart; for in-process (hot-hook)
reloads the kit exposes manual cache invalidation (`AgentLoader.invalidateCache()`,
`CatalogModelResolver.invalidateCache()`, `ModelsDevSource.resetCache()`) and still
registers no watcher.

```ts
import {
  AI_CONFIG_META_FILE, appMetaFiles, hasMetaFile,
  metaFileNode, ensureMetaFile, reloadOnMetaFileChange,
} from 'adonis-ai-kit/adonis'

appMetaFiles(app)                       // app.rcFile.metaFiles ([] when absent)
hasMetaFile(app, AI_CONFIG_META_FILE)    // pattern already registered?
metaFileNode('./config/ai.ts')           // { pattern, reloadServer: true }
ensureMetaFile(appMetaFiles(app), './config/ai.ts') // new list, idempotent, input not mutated
reloadOnMetaFileChange(app, './config/ai.ts')       // reloadServer === true for that pattern
```

## Testing

In tests (`isTest(app)`, i.e. `app.getMode() === 'test'`), override the binding without touching
the original:

```ts
import { bindAi, resetAi, restoreAi } from 'adonis-ai-kit/adonis'

await bindAi(app, fakeAi)
// ...run assertions...
await restoreAi(app)   // or await resetAi(app)
```

## Application state (AdonisJS 7)

Pure read-only wrappers around `@adonisjs/application`. **No `app.env`, no `app.metaFiles`, no `app.errorHandler`.**
`app.rcFile.metaFiles` is the meta-files location. There is no `@adonisjs/core/services/env`; environment variables
come from `@adonisjs/env` (`@adonisjs/core/env` re-exports it).

```ts
import {
  appMode, appEnvironment, inProduction, inDev, inTest, isWarmup, isConsole, isRepl,
  nodeEnvironment, usingVineJS,
} from 'adonis-ai-kit/adonis'

appMode(app)        // app.getMode(): run|console|repl|test|warmup (installed types say run|warmup; tolerant)
appEnvironment(app) // app.getEnvironment(): web|console|test|repl|unknown
inProduction(app)   // app.inProduction / app.nodeEnvironment === 'production'
inDev(app)          // app.inDev
inTest(app)         // app.inTest / appMode==='test' / appEnvironment==='test'
isWarmup(app)       // app.getMode()==='warmup'
isConsole(app)      // app.getMode() === 'console' (mode only; check appEnvironment for 'console')
isRepl(app)         // app.getMode()==='repl' / appEnvironment==='repl'
nodeEnvironment(app)// app.nodeEnvironment
usingVineJS(app)    // app.usingVineJS
```

### Paths

```ts
import { appRoot, appPath, appMakePath, configPath, appConfigPath, appHostPath, hostPath } from 'adonis-ai-kit/adonis'

appRoot(app)              // app.appRoot (URL -> filesystem path)
appPath(app, ...segments) // appMakePath alias
appMakePath(app, ...s)    // app.makePath(...s) ?? app.appRoot + s
configPath(app, ...s)     // app.configPath(...s) ?? appRoot/config + s
appConfigPath(app, ...s)  // app.configPath(...s)
appHostPath(app, ...s)    // app.hostPath(...s) ?? app.makePath(...s)
await hostPath(...s)      // app.makePath(...s) via @adonisjs/core/services/app, else working-dir + s (async)
```

(`src/host_paths.ts`.) `app.appRoot`, `app.makePath`, `app.configPath`, `app.hostPath` are read; nothing else.

## Configuration

```ts
import { configGet, configSet, appConfigPath, defineAiConfigProvider } from 'adonis-ai-kit/adonis'

configGet(app, 'ai.default', 'openai')  // app.config.get(key, fallback)
configSet(app, 'ai.default', 'x')       // app.config.set(key, value)
appConfigPath(app, 'ai.ts')             // app.configPath('ai.ts')

// AdonisJS configProvider for config/ai.ts:
export default defineAiConfigProvider({ default: 'openai', providers: { /* ... */ } })
// or an async resolver: defineAiConfigProvider(async (app) => ({ ... }))
```

`defineAiConfigProvider` returns `@adonisjs/core` `configProvider.create(async (app) => defineConfig(...))`.
`AiProvider.register()` reads `app.config.get('ai')` and resolves a `configProvider` if present.

## Secrets & environment

```ts
import { Env } from '@adonisjs/env' // or @adonisjs/core/env ; NO app.env; NO @adonisjs/core/services/env
import {
  readAppEnv, appEnv, loadEnv,
  approvalsSecretFromEnv, requireApprovalSecret, approvalSecret, redactSecret, serializeAs,
  ApprovalSecret, APPROVAL_SECRET_MIN_BYTES,
} from 'adonis-ai-kit/adonis'

readAppEnv(env, 'OPENAI_API_KEY', fallback) // env.get(key, fallback); @adonisjs/env Env
appEnv(app, 'KEY', fallback)                // process.env; never app.env
await loadEnv(app.appRoot, schema)          // @adonisjs/env Env.create(appRoot, schema)

// approvals.secret: an ApprovalSecret (HMAC), at least 32 bytes (APPROVAL_SECRET_MIN_BYTES); read from env.
approvals.secret = approvalsSecretFromEnv(env, 'AI_APPROVAL_SECRET', 'APP_KEY') // ApprovalSecret; fallback APP_KEY
// or approvals.secret = requireApprovalSecret(env.get('AI_APPROVAL_SECRET'))
// or approvals.secret = approvalSecret(env.get('AI_APPROVAL_SECRET')!)

redactSecret(secret) // '[redacted]'
serializeAs(value)   // JSON-safe; ApprovalSecret + secret-looking keys -> '[redacted]'
```

`ApprovalSecret` redacts itself in `JSON`, `String`, `util.inspect`. `approvals.secret` >= 32 bytes
(`APPROVAL_SECRET_MIN_BYTES`); **never** log the value; nothing is ever printed. `@adonisjs/env` `Env.schema.string.optional()`
for `AI_APPROVAL_SECRET`. `approvals.mode` default `blocking`; `approvals.secret` required for `resumable`.
