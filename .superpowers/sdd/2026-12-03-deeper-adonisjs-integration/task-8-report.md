# Task 8 report — optional `@adonisjs/transmit` realtime

## Contracts verified (Step 1)

Verified installed **`@adonisjs/transmit@3.0.2`** + **`@boringnode/transmit@0.4.4`** (not `@adonisjs/transmit@3.0.1`); `@adonisjs/core@7.6.0`; Context7 `/adonisjs/transmit@3`. Context7 installed contracts took precedence.

- `@adonisjs/transmit` root exports `configure`, `defineConfig`, `stubsRoot`; no root `Transmit`, `TransmitAdonisAdapter`, `registerRoutes`, `transmit`, `TransmitAdonisAdapter` export invented.
- `@adonisjs/transmit/services/main` default `transmit`.
- `@adonisjs/transmit/transmit_provider`; app registers `@adonisjs/transmit/transmit_provider`; `@adonisjs/transmit` `defineConfig`; provider reads `transmit`.
- `TransmitAdonisAdapter extends @boringnode/transmit` `Transmit<HttpContext>`; constructor receives router; `registerRoutes(routeHandlerModifier?: (route: Route) => void): void`.
- `transmit.registerRoutes(routeHandlerModifier?)`, **not** passing router; **actual first arg is route modifier, not router**.
- Registers `GET __transmit/events`, `POST __transmit/subscribe`, `POST __transmit/unsubscribe`; optional modifier applied to each.
- `transmit.broadcast(channel, payload?)`, called with `(channel, event)`; `broadcastExcept`, `authorize`, `subscribe`, `unsubscribe`, `shutdown`, `on`, etc. present.
- `transmit.registerRoutes` belongs in app-owned **`start/routes`**, usually `@adonisjs/transmit/services/main`, **not** `start/transmit`; Context7 `start/transmit` is for app authorization/preload. `app.startPath`, `app.getMode`, `app.getEnvironment`, `app.getMode()==='warmup'`, `app.getEnvironment()==='web'`, `app.getMode() !== 'warmup' && app.getEnvironment() === 'web'`.
- `@adonisjs/transmit@3.0.2` root `package.json` verified; `@adonisjs/transmit@3.0.1` not used. No `@adonisjs/transmit/registerRoutes`. `@adonisjs/queue` `scheduler:run` not relevant.

## Implemented

### `src/events/adonis_transmit.ts`
- `adonisTransmitObserver(app, channelFor?: AiTransmitChannelFor): Promise<AiObserver>`.
- `AiTransmitChannelFor = string | ((event: AiEvent) => string | null | undefined)`; string or fn; `null`, `undefined`, `''`, or otherwise no channel skips; observer errors swallowed.
- `channelFor` default `'ai'` when omitted.
- `app.container.make('transmit')`; `transmit.broadcast(channel, event)`; reuses/preserves `transmitObserver`, `TransmitLike`, `AiEvent`, `AiObserver`.
- Lazy `await import('@adonisjs/transmit')`; optional peer; no hard runtime dependency.
- No-op when package missing, `transmit` missing, `transmit.broadcast` unavailable, transmit resolution fails, or `app.getMode()==='warmup'`. Construction no-op; root emitter unaffected. No-op `warmup`.
- `AdonisTransmit`, `TransmitAdonisAdapter` (incl. `registerRoutes`, `authorize`, `subscribe`, `unsubscribe`, `broadcast`, `broadcastExcept`, `on`, `shutdown`); actual `@adonisjs/transmit` `TransmitAdonisAdapter` type compatibility checked.
- `composeAiObservers(...observers)` + `composeAiObservers(observers)`; ordered additive fan-out; `emitterObserver` + `transmitObserver`/`adonisTransmitObserver`; skips `null` / `undefined`; per-observer errors swallowed; no-op empty; root `ai:*`, `EventsList`, `fallback_invoked`, `emitterObserver`, `EventBuffer` unchanged.
- `registerAiTransmitRoutes(app, routeHandlerModifier?)`.
  - no-op `warmup`; no-op when `@adonisjs/transmit` missing; no-op when `transmit` / `transmit.registerRoutes` missing.
  - `app.container.make('transmit')`; `app.container.make('router')`; router was passed at `TransmitAdonisAdapter` construction.
  - `transmit.registerRoutes(routeHandlerModifier?)`; passes `(route: Route) => void`, not router; `transmit.registerRoutes()` when no modifier.
- Re-exported from `adonis-ai-kit/events`.

### `AiProvider`
- `AiProviderOptions`; constructor `(app, options: AiProviderOptions = {})`.
- `transmit?: boolean | { channelFor?: AiTransmitChannelFor; registerRoutes?: boolean; routeHandlerModifier?: (route: Route) => void }`.
- Constructor `transmit` wins when set; otherwise reads `app.config.get('ai.transmit')`; nested `ai.transmit` fallback. `transmit: true` / `{}` enables; default `false`; `transmit:false` disables. `channelFor`, `registerRoutes`, `routeHandlerModifier`.
- Provider `register()` composes `emitterObserver(emitter)` + `adonisTransmitObserver(app, transmit.channelFor)` (which returns `transmitObserver(transmit, channelFor)`) through `composeAiObservers`. Existing `emitterObserver`, `transmitObserver`, `AiManager`, `EventsList`, `approvals`, `ConversationStore`, `ScopedAiManager`, `ScopedAiManager.withDefaults`, `ConversationConflictError`, `ApprovalSecret`, `CostTracker`, `@adonisjs/queue`, `@adonisjs/lucid`, secret masking preserved. Root `ai:*` events still flow.
- `getMode()==='warmup'` skipped; optional package/transmit no-op. `app.container.make('emitter')`, `app.container.make('logger')`, `app.container.make('transmit')`, `app.container.make('router')`, `app.container.make('ai')`; no `app.env`, `app.metaFiles`, `app.errorHandler`, `app.rcFile.metaFiles`, `container.swap`, `container.swap('ai')`, `container.bindValue('ai',…)`, `container.restore('ai')`, `container.restoreAll`. AdonisJS `@adonisjs/core ^7`.
- **Route registration is not automatic** unless `transmit` is an object and `registerRoutes === true`. `registerRoutes===true` calls `registerAiTransmitRoutes(app, routeHandlerModifier)`. `transmit:true` alone does not. Apps can instead call `registerAiTransmitRoutes(app)` / `transmit.registerRoutes(...)` from app-owned `start/routes`. `@adonisjs/transmit` provider itself remains app-owned.

### Stubs
- `stubs/start/transmit.stub`; `stubsStartTransmit`.
- `stubs/make/transmit_routes.stub`; `makeTransmitRoutesStub`.
- Content includes `@adonisjs/transmit/services/main`, `transmit.registerRoutes`, `transmit.broadcast`, `app.startPath`, `app.getMode`, `app.getEnvironment`, `start/transmit`, `start/routes`; `app.getMode()==='warmup'`, `app.getMode() !== 'warmup'`, `app.getEnvironment()==='web'`, `app.getMode() !== 'warmup' && app.getEnvironment() === 'web'`. `app.startPath`. No invented package subpath. No app `start/transmit` route registration recommended; route registration in `start/routes`.
- Build copies `stubs` to `dist/stubs`; package `files` includes `dist`; `@adonisjs/transmit` optional peer.

### Package + docs
- `package.json`: optional peer `@adonisjs/transmit` `^3.0.2`, `peerDependenciesMeta.@adonisjs/transmit.optional=true`; devDependency `@adonisjs/transmit` `3.0.2` for tests; no runtime hard dependency; package `exports` `./events` retained; `@adonisjs/core` `^7.0.0`. Lockfile updated only for `@adonisjs/transmit` + transitive packages + root metadata.
- `docs/guide/transmit.md`; VitePress sidebar `Realtime Transmit` `/guide/transmit`.
- `CHANGELOG.md` `[Unreleased]`.
- `response.streamAI` **not replaced**; `src/response_macro.ts` unchanged. `mode: 'sse' | 'events' | 'text' | 'ui'`; `event`, `heartbeatMs`, `headers`, `onError`, `[DONE]` / `DONE`, `abort`, `toUIMessageStreamResponse`, `StreamAIOptions`, `AiStreamPart`, `sse`, `events`, `text`, `ui`, `fullStream`, `textStream`, `[DONE]`. Other Tasks 1–7 APIs unchanged.

## Tests (TDD)
Failing tests first in `tests/unit/events/adonis_transmit.spec.ts`.
- `adonisTransmitObserver`: container `transmit`; `(channel,event)`; `channelFor` string/fn; skipped channels; throwing `channelFor`; throwing/rejecting `broadcast`; missing package/transmit; missing `broadcast`; `warmup`; actual `TransmitAdonisAdapter` contract shape.
- `composeAiObservers`: order; varargs + array; `null` / `undefined`; one failure does not stop others; no-op; root events not removed.
- `registerAiTransmitRoutes`: `router` + `transmit`; modifier forwarded; called with no modifier; **not** passing router; `warmup`; optional package/transmit no-op.
- `AiProvider`: constructor `app, options={}`; `AiProviderOptions`; `transmit` bool/object; `channelFor`; `registerRoutes`; `routeHandlerModifier`; `app.config.get('ai.transmit')`; constructor override; `emitterObserver` + `transmitObserver` composition; root `ai:*`; `warmup`; no transmit; `registerRoutes!==true` no registration; `registerRoutes===true`; app-owned `start/routes`.
- Stubs/package/docs/changelog/sidebar; portability allowlist additive.

## Fresh gates (all PASS)
- `npm run typecheck`
- `npx tsc --noEmit`
- `npm run lint`
- `npm test` — **1070 passed, 1 skipped (1071)**, exit 0
- `npm run build`
- `npm run test:regression` — **50 passed + 12 passed**, exit 0
- `npm run docs:build`
- `git diff --check`
- `npm ci` — lockfile clean restore; minimal `@adonisjs/transmit` lockfile addition verified
- Runtime check with module loading hooks blocking `@adonisjs/transmit`: `adonisTransmitObserver` + `registerAiTransmitRoutes` no-op, no container access.

## Explicitly not added
No app-owned `@adonisjs/transmit` provider registration inside kit; no route auto-registration except `transmit.registerRoutes===true`; no replacement for `response.streamAI`, `emitterObserver`, `transmitObserver`, `TransmitLike`, `EventBuffer`, `AiEvent`, `EventsList`, `AiManager`, `approvals`, `ConversationStore`, `ScopedAiManager`, `ScopedAiManager.withDefaults`, `@adonisjs/queue`, `@adonisjs/lucid`, `ConversationConflictError`, `ApprovalSecret`, or secret masking. No removals.
