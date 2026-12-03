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
| `register()` | bindings are collected | `container.singleton('ai', ...)`. Reads `app.config.get('ai', { default: 'openai', providers: {} })`. Resolves `app.container.make('logger')` and `app.container.make('emitter')`. Builds `AiManager` with `emitterObserver`. **Nothing else** (no DB, queue, transmit, redis, routes, spawned processes). |
| `boot()` | app boots | `registerResponseMacro()` (`response.streamAI`). |
| `start()` | after all providers booted, before preloads | Registers `app.terminating(...)` **once** so `shutdown()` runs on app termination. Registers **no routes**. Skips optional resource wiring in `warmup` mode. |
| `ready()` | app fully ready (preloads imported; HTTP server listening) | No-op. **Never called in `warmup` mode.** |
| `shutdown()` | graceful termination | `await this.manager?.shutdown()` (`AiManager.shutdown`); tolerates an unbuilt manager. **Not called in `warmup` mode.** |

The provider needs no app-owned preloads and registers nothing in `start/`. Routes belong in
`boot`/your app's `start/routes`; this kit registers no routes.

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
await restoreAi(app)                                      // container.restore('ai') + container.restoreAll(); restore original
await resetAi(app)                                        // restoreAi + clear snapshot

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
> `restoreAi` / `resetAi` always call `container.restore('ai')` + `container.restoreAll()` and
> then restore the snapshot via `container.bindValue('ai', original)`.
>
> **Residual no-public-unbind note:** on `@adonisjs/fold`, `container.restore` /
> `container.restoreAll` only clear swaps and `bindValue` has no public unbind. Restoring the
> original `'ai'` **value** via `container.bindValue('ai', original)` makes `make('ai')` return
> the original again; when `'ai'` had no original binding, a real fold container has no public
> API to remove the added `'ai'` entry. `container.swap` is class-only and never used on `'ai'`.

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

## Testing

In tests (`isTest(app)`, i.e. `app.getMode() === 'test'`), override the binding without touching
the original:

```ts
import { bindAi, resetAi, restoreAi } from 'adonis-ai-kit/adonis'

await bindAi(app, fakeAi)
// ...run assertions...
await restoreAi(app)   // or await resetAi(app)
```
