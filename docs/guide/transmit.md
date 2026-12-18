---
description: "Realtime AI events with @adonisjs/transmit: install and app wiring, enabling kit event forwarding, and routes in start/routes."
---

# Realtime with `@adonisjs/transmit`

`adonis-ai-kit` can forward its `AiEvent` lifecycle events to **`@adonisjs/transmit`** channels. This is additive: the
AdonisJS emitter (`ai:<type>`, `ai:call:started`, `ai:call:completed`, `ai:fallback`, `ai:agent:*`, `ai:approval:*`,
`ai:cost`, `EventsList`, `emitterObserver`, `transmitObserver`, `EventBuffer`, ...) still receives every event, and
`response.streamAI` is **not** replaced.

`@adonisjs/transmit` is an **optional peer**. The kit lazy-loads it, no-ops when it is not installed, no-ops when no
`transmit` binding is available, swallows observer errors, and does nothing in `app.getMode() === 'warmup'`. Nothing in
this kit registers an app-owned `@adonisjs/transmit` provider; register it in your app. Nothing is auto-registered
unless `transmit.registerRoutes === true`; normal route registration belongs in app-owned **`start/routes`**.

## Install and app wiring

```bash
npm i @adonisjs/transmit
node ace configure @adonisjs/transmit
```

App-owned `adonisrc.ts` needs `@adonisjs/transmit/transmit_provider` (or run `node ace configure @adonisjs/transmit`).
Render `@adonisjs/transmit` `defineConfig(...)`. The verified package contract is `@adonisjs/transmit@3.0.2`; root
`@adonisjs/transmit` exports `configure`, `defineConfig`, `stubsRoot`, **not** a root `Transmit`,
`TransmitAdonisAdapter`, `registerRoutes`, or `transmit`. The service instance is:

```ts
import transmit from '@adonisjs/transmit/services/main'

transmit.broadcast('ai', { type: 'call:completed' })
```

## Enable kit event forwarding

```ts
import type { ApplicationService } from '@adonisjs/core/types'
import AiProvider from 'adonis-ai-kit/providers/ai_provider'
// or construct kit's provider in your app-owned provider

export default class AppAiProvider extends AiProvider {
  constructor(app: ApplicationService) {
    super(app, {
      transmit: {
        // string or `(event: AiEvent) => string | null | undefined`; omitted defaults to `'ai'`.
        // Return `null`, `undefined`, or `''` to skip an event. `channelFor` errors are swallowed.
        channelFor(event) {
          if (event.type === 'call:started' && typeof event.metadata?.sessionId === 'string') {
            return `sessions/${event.metadata.sessionId}`
          }
          return 'ai'
        },
        // Optional. Default `false`. Apps can instead call `transmit.registerRoutes(...)` from `start/routes`.
        registerRoutes: false,
        // Optional `(route: Route) => void`, passed to `transmit.registerRoutes(routeHandlerModifier)`.
        routeHandlerModifier(route) {
          // route.middleware(...)
          void route
        },
      },
    })
  }
}
```

Or configure it without constructing options:

```ts
// config/ai.ts
export default {
  // ...
  transmit: true,
  // transmit: { channelFor: 'ai', registerRoutes: false, routeHandlerModifier(route) { void route } },
}
```

Constructor `options.transmit` wins when present; otherwise `app.config.get('ai.transmit')`. `transmit?: boolean | {
channelFor?: AiTransmitChannelFor; registerRoutes?: boolean; routeHandlerModifier?: (route: Route) => void }`.
The kit type is `AiProviderOptions`. `transmit: true` uses channel `'ai'`. Root `ai:*` emitter events are composed with
`emitterObserver(emitter)` + `transmitObserver(transmit, channelFor)` through `composeAiObservers`, and forwarded events
are `transmit.broadcast(channel, event)`.

### Programmatic observer

```ts
import { adonisTransmitObserver, composeAiObservers, emitterObserver } from 'adonis-ai-kit/events'
import emitter from '@adonisjs/core/services/emitter'
import app from '@adonisjs/core/services/app'

const observer = composeAiObservers(
  emitterObserver(emitter),
  await adonisTransmitObserver(app, 'ai')
)

// or dynamic per event:
const sessionObserver = await adonisTransmitObserver(app, (event) => {
  if (event.type !== 'call:started') return null
  const sessionId = event.metadata?.sessionId
  return typeof sessionId === 'string' ? `sessions/${sessionId}` : undefined
})

await observer.emit({ /* AiEvent */ } as never)
void sessionObserver
```

`adonisTransmitObserver(app, channelFor?)` is async and returns `AiObserver`. It resolves
`app.container.make('transmit')`. The returned `TransmitAdonisAdapter` / `AdonisTransmit` contract is satisfied by
`@adonisjs/transmit` `TransmitAdonisAdapter extends @boringnode/transmit Transmit<HttpContext>`.
`AiTransmitChannelFor` is `string | ((event: AiEvent) => string | null | undefined)`. `no-op warmup`; no package/no
transmit no-op; observer errors are swallowed; `transmitObserver`, `TransmitLike`, `AiEvent`, `AiObserver`, `EventsList`
are preserved.

## Routes: `start/routes`, not `start/transmit`

`@adonisjs/transmit` `TransmitAdonisAdapter.registerRoutes(routeHandlerModifier?)` registers:

- `GET __transmit/events`
- `POST __transmit/subscribe`
- `POST __transmit/unsubscribe`

The optional `routeHandlerModifier` receives one `Route` and is applied to all three. **The first argument is not a
router**; it is not called with `app.container.make('router')`. The router was passed when `@adonisjs/transmit`
constructed `TransmitAdonisAdapter`; `app.container.make('router')` is used by the app/provider, but
`transmit.registerRoutes(routeHandlerModifier?)` only takes a route modifier.

Register routes in app-owned **`start/routes`**, not inside `start/transmit`:

```ts
// start/routes.ts
import app from '@adonisjs/core/services/app'
import transmit from '@adonisjs/transmit/services/main'
// kit alternative: import { registerAiTransmitRoutes } from 'adonis-ai-kit/events'

// Guarding registration in app-owned `start/routes`; `app.startPath` refers to app `start/`.
if (app.getMode() !== 'warmup' && app.getEnvironment() === 'web') {
  transmit.registerRoutes((route) => {
    // e.g. route.middleware(...)
    void route
  })

  // kit alternative:
  // await registerAiTransmitRoutes(app, (route) => { /* route.middleware(...) */ })
}

// `app.startPath('routes.ts')`, `app.startPath('transmit.ts')`; `app.getMode`, `app.getEnvironment`.
```

### `registerAiTransmitRoutes`

```ts
export async function registerAiTransmitRoutes(
  app: unknown,
  routeHandlerModifier?: (route: Route) => void
): Promise<void>
```

- checks `app.getMode() === 'warmup'`;
- no-op when `@adonisjs/transmit` is missing;
- no-op when `transmit` / `transmit.registerRoutes` is missing;
- resolves only `app.container.make('transmit')` (the router was passed when `@adonisjs/transmit` constructed its adapter);
- calls `transmit.registerRoutes(routeHandlerModifier)`, or `transmit.registerRoutes()` when no modifier is given;
- never calls `transmit.registerRoutes(app.container.make('router'))`.

Provider `transmit.registerRoutes` option name vs `@adonisjs/transmit` method name: kit's provider option
`registerRoutes === true` causes kit to call `registerAiTransmitRoutes` from `boot()` (never `start()`, which stays
route-free); apps can leave it `false` and register routes themselves in `start/routes`. `routeHandlerModifier` is
forwarded when kit registers.

## `start/transmit`

**`start/transmit`** is an app-owned preload for transmit authorization and related setup, generated by
`stubs/start/transmit.stub` (`stubsStartTransmit`; `app.startPath`, `app.getMode`, `app.getEnvironment`,
`app.startPath('transmit.ts')`, `@adonisjs/transmit/services/main`, `transmit.registerRoutes`, `transmit.broadcast`,
`start/transmit`, `start/routes`). The `@adonisjs/transmit` examples register `transmit.authorize` in
`start/transmit`, add `start/transmit` to `preloads`, and register `transmit.registerRoutes` in `start/routes`, **not**
`start/transmit`. Additional scaffold stub `stubs/make/transmit_routes.stub` (`makeTransmitRoutesStub`) contains route
registration for `start/routes`. No invented package subpath is used; import only `@adonisjs/transmit/services/main`.

```ts
// start/transmit.ts
import transmit from '@adonisjs/transmit/services/main'

transmit.authorize<{ id: string }>('ai/users/:id', (ctx, params) => {
  // `ctx` here only carries authenticated user when your app-owned `start/routes`
  // applies auth middleware to `__transmit/subscribe` (and possibly `__transmit/unsubscribe`).
  const user = (ctx as { auth?: { user?: { id?: number | string } } }).auth?.user
  return user?.id === params.id
})
```

```ts
// app `adonisrc.ts` sketch (app-owned; kit does not edit it for you)
// preloads: [..., () => import(app.startPath('transmit.ts'))]
```

Warmup/environment registration in app-owned `start/routes` / preloads commonly uses
`app.getMode() === 'warmup'`, `app.getEnvironment() === 'web'`, and
`app.getMode() !== 'warmup' && app.getEnvironment() === 'web'`. Kit `registerAiTransmitRoutes` checks warmup itself;
your app can still apply the web guard. Do not put `transmit.registerRoutes` in `start/transmit` unless your app intends
it; prefer `start/routes`.

## Keeping `response.streamAI`

Realtime Transmit events are separate from per-response streaming. `response.streamAI` remains intact and is **not**
replaced. All existing `StreamAIOptions` keep working:

- `mode: 'sse' | 'events' | 'text' | 'ui'`;
- `event`, `heartbeatMs`, `headers`, `onError`, `onChunk`, `onFinish`, `exposeErrors`;
- `[DONE]` (`DONE`) sentinel for SSE; `streamResult.abort(...)` (`abort`) cancels generation;
- `mode: 'ui'` uses `streamResult.toUIMessageStreamResponse()` (`toUIMessageStreamResponse`) for AI SDK UI / `useChat`;
- `mode: 'events'`, `mode: 'sse'`, `mode: 'text'`, SSE keep-alive `: ping`, error events, `Content-Type`, `X-Accel-Buffering`.

```ts
response.streamAI(await ai.streamText({ prompt: 'Write a tagline' }), { mode: 'sse' })
response.streamAI(await ai.streamText({ prompt: 'Write a tagline' }), { mode: 'events', event: 'message', heartbeatMs: 15_000 })
response.streamAI(await ai.streamText({ prompt: 'Write a tagline' }), { mode: 'text', headers: { 'X-Accel-Buffering': 'no' } })
response.streamAI(await ai.streamText({ prompt: 'Write a tagline' }), { mode: 'ui', onError(error) { console.error(error) } })
```
