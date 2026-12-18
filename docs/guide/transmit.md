---
description: "Realtime AI events with @adonisjs/transmit: install and app wiring, enabling kit event forwarding, and routes in start/routes."
---

# Realtime with `@adonisjs/transmit`

Push AI lifecycle events (`call:started`, `call:completed`, `fallback`, `agent:*`, `approval:*`, `cost`, ...) to the
browser over Transmit channels, while the AdonisJS emitter keeps receiving them.

`@adonisjs/transmit` is an **optional peer**: the kit lazy-loads it, no-ops when it is not installed or no `transmit`
binding exists, swallows observer errors, and does nothing in `app.getMode() === 'warmup'`. The integration is
additive - the emitter (`ai:<type>`, `EventsList`, `emitterObserver`, `EventBuffer`, ...) still receives every event,
and `response.streamAI` is **not** replaced. The kit registers no app-owned `@adonisjs/transmit` provider; register it
in your app. The verified package contract is `@adonisjs/transmit@3.0.2` (with `@boringnode/transmit@0.4.4`).

## Setup

```bash
npm i @adonisjs/transmit
node ace configure @adonisjs/transmit
```

Your `adonisrc.ts` needs `@adonisjs/transmit/transmit_provider`, and you render the `@adonisjs/transmit`
`defineConfig(...)` yourself. The package root exports `configure`, `defineConfig` and `stubsRoot` - **not** a root
`Transmit`, `TransmitAdonisAdapter`, `registerRoutes` or `transmit`. Use the service instance:

```ts
import transmit from '@adonisjs/transmit/services/main'

transmit.broadcast('ai', { type: 'call:completed' })
```

## The task: forward kit events to channels

The smallest setup is one config key:

```ts
// config/ai.ts
export default {
  // ...
  transmit: true, // all events go to the 'ai' channel
}
```

Or with per-event channels:

```ts
// config/ai.ts
export default {
  // ...
  transmit: {
    // string or `(event: AiEvent) => string | null | undefined`; omitted defaults to `'ai'`.
    // Return `null`, `undefined`, or `''` to skip an event. `channelFor` errors are swallowed.
    channelFor(event) {
      if (event.type === 'call:started' && typeof event.metadata?.sessionId === 'string') {
        return `sessions/${event.metadata.sessionId}`
      }
      return 'ai'
    },
    registerRoutes: false,
    routeHandlerModifier(route) {
      // route.middleware(...)
      void route
    },
  },
}
```

The same options can be passed when constructing the provider (a constructor option wins over `config.ai.transmit`):

```ts
import AiProvider from 'adonis-ai-kit/providers/ai_provider'

export default class AppAiProvider extends AiProvider {
  constructor(app: ApplicationService) {
    super(app, { transmit: { channelFor: 'ai', registerRoutes: false } })
  }
}
```

`transmit?: boolean | { channelFor?: AiTransmitChannelFor; registerRoutes?: boolean; routeHandlerModifier?: (route: Route) => void }`
is `AiProviderOptions`. `transmit: true` uses channel `'ai'`. The provider composes
`emitterObserver(emitter)` + `adonisTransmitObserver` through `composeAiObservers`; forwarded events are
`transmit.broadcast(channel, event)`.

### Programmatic observer

```ts
import { adonisTransmitObserver, composeAiObservers, emitterObserver } from 'adonis-ai-kit/events'
import emitter from '@adonisjs/core/services/emitter'
import app from '@adonisjs/core/services/app'

const observer = composeAiObservers(emitterObserver(emitter), await adonisTransmitObserver(app, 'ai'))

// or dynamic per event:
const sessionObserver = await adonisTransmitObserver(app, (event) => {
  if (event.type !== 'call:started') return null
  const sessionId = event.metadata?.sessionId
  return typeof sessionId === 'string' ? `sessions/${sessionId}` : undefined
})
```

`adonisTransmitObserver(app, channelFor?)` is async and returns an `AiObserver`; it resolves
`app.container.make('transmit')`. `AiTransmitChannelFor` is `string | ((event: AiEvent) => string | null | undefined)`.
`composeAiObservers(...observers)` fans out in order, skips `null`/`undefined` and swallows per-observer errors.

## Routes: `start/routes`, not `start/transmit`

`@adonisjs/transmit` `TransmitAdonisAdapter.registerRoutes(routeHandlerModifier?)` registers
`GET __transmit/events`, `POST __transmit/subscribe` and `POST __transmit/unsubscribe`. The optional
`routeHandlerModifier` receives one `Route` and is applied to all three. **Its first argument is not a router** - the
router was passed when `@adonisjs/transmit` constructed its adapter.

```ts
// start/routes.ts
import app from '@adonisjs/core/services/app'
import transmit from '@adonisjs/transmit/services/main'
// kit alternative: import { registerAiTransmitRoutes } from 'adonis-ai-kit/events'

if (app.getMode() !== 'warmup' && app.getEnvironment() === 'web') {
  transmit.registerRoutes((route) => {
    // e.g. route.middleware(...)
    void route
  })

  // kit alternative:
  // await registerAiTransmitRoutes(app, (route) => { /* route.middleware(...) */ })
}
```

### `registerAiTransmitRoutes`

```ts
export async function registerAiTransmitRoutes(
  app: unknown,
  routeHandlerModifier?: (route: Route) => void
): Promise<void>
```

- checks `app.getMode() === 'warmup'` and returns in warmup;
- no-op when `@adonisjs/transmit` is missing, or when `transmit` / `transmit.registerRoutes` is missing;
- resolves only `app.container.make('transmit')` (never `app.container.make('router')`);
- calls `transmit.registerRoutes(routeHandlerModifier)`, or `transmit.registerRoutes()` without a modifier;
- never calls `transmit.registerRoutes(app.container.make('router'))`.

The provider option `registerRoutes === true` makes the kit call `registerAiTransmitRoutes` from `boot()` - never
from `start()`, which stays route-free. Apps can leave it `false` and register routes themselves in `start/routes`
(the normal place); `start/transmit` is the app-owned preload for authorization such as `transmit.authorize`, not for
`registerRoutes`.

## `start/transmit` (authorization)

`start/transmit` is an app-owned preload for transmit authorization and related setup, generated by
`stubs/start/transmit.stub`; `stubs/make/transmit_routes.stub` holds route registration for `start/routes`.

```ts
// start/transmit.ts
import transmit from '@adonisjs/transmit/services/main'

transmit.authorize<{ id: string }>('ai/users/:id', (ctx, params) => {
  // ctx carries the authenticated user only when your app-owned start/routes applies
  // auth middleware to __transmit/subscribe (and possibly __transmit/unsubscribe)
  const user = (ctx as { auth?: { user?: { id?: number | string } } }).auth?.user
  return user?.id === params.id
})
```

```ts
// adonisrc.ts (app-owned; the kit does not edit it for you)
// preloads: [..., () => import(app.startPath('transmit.ts'))]
```

Warmup/environment registration in app-owned `start/routes` or preloads commonly uses `app.getMode() === 'warmup'`
and `app.getEnvironment() === 'web'`. Kit `registerAiTransmitRoutes` checks warmup itself; your app can still apply
the web guard.

## Keeping `response.streamAI`

Realtime Transmit events are separate from per-response streaming: `response.streamAI` remains intact and is **not**
replaced. Use it for the model response itself and Transmit for lifecycle events across requests. All existing
`StreamAIOptions` keep working: `mode`, `event`, `onChunk`, `onFinish`, `onError`, `headers`, `heartbeatMs` and
`exposeErrors`; the returned stream result still exposes its own members (such as `abort` and
`toUIMessageStreamResponse`).
