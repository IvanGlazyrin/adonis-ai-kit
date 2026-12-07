import type { Route } from '@adonisjs/core/http'
import { transmitObserver, type TransmitLike } from './transmit_observer.js'
import type { AiEvent, AiObserver } from './types.js'

/** Optional `@adonisjs/transmit` package name. Loaded lazily; never a hard dependency. */
export const ADONIS_TRANSMIT_PACKAGE = '@adonisjs/transmit'

/** Container binding registered by `@adonisjs/transmit/transmit_provider`. */
export const TRANSMIT_BINDING = 'transmit'

/** Router binding used by `@adonisjs/transmit` when it constructs `TransmitAdonisAdapter`. */
export const ROUTER_BINDING = 'router'

/** Default channel used when `adonisTransmitObserver` is enabled without a `channelFor`. */
export const DEFAULT_AI_TRANSMIT_CHANNEL = 'ai'

/** Which channel an event goes to. `null` / `undefined` / `''` skips broadcasting. */
export type AiTransmitChannelFor = string | ((event: AiEvent) => string | null | undefined)

/** Optional `Route` modifier applied by `@adonisjs/transmit` to `__transmit/*` routes. */
export type AiTransmitRouteHandlerModifier = (route: Route) => void

/** Minimal structural contract satisfied by `@adonisjs/transmit/services/main`. */
export interface AdonisTransmit extends TransmitLike {
  /** Broadcast `payload` to `channel`. */
  broadcast(channel: string, payload?: unknown): unknown
}

/**
 * `@adonisjs/transmit` `TransmitAdonisAdapter` (`@boringnode/transmit` `Transmit<HttpContext>`).
 * `registerRoutes` registers `GET __transmit/events`, `POST __transmit/subscribe`, `POST __transmit/unsubscribe`;
 * the first arg is a route modifier, **not** a router. The router was passed at construction.
 */
export interface TransmitAdonisAdapter extends AdonisTransmit {
  registerRoutes(routeHandlerModifier?: AiTransmitRouteHandlerModifier): void
  authorize(
    channel: string,
    callback: (context: unknown, params: Record<string, string>) => boolean | Promise<boolean>
  ): void
  subscribe(params: { uid: string; channel: string; context?: unknown; skipAuthorization?: boolean }): Promise<boolean>
  unsubscribe(params: { uid: string; channel: string; context?: unknown }): Promise<boolean>
  broadcastExcept(channel: string, payload: unknown, senderUid: string | string[]): void
  on(event: string, callback: (payload: unknown) => void): () => void
  shutdown(): Promise<void>
}

/** App shape read by Adonis transmit helpers. */
export interface AiTransmitApp {
  container?: {
    make?(key: string, runtimeValues?: unknown[]): Promise<unknown> | unknown
    [key: string]: unknown
  }
  getMode?: () => string
  [key: string]: unknown
}

const noopObserver: AiObserver = { async emit() {} }

function warmup(app: AiTransmitApp | undefined | null): boolean {
  try {
    return typeof app?.getMode === 'function' ? app.getMode() === 'warmup' : false
  } catch {
    return false
  }
}

async function containerMake(app: AiTransmitApp, key: string): Promise<unknown> {
  const container = app.container
  if (!container || typeof container.make !== 'function') throw new Error(`Cannot resolve "${key}"`)
  return await container.make(key)
}

/** Lazily check that optional `@adonisjs/transmit` can be imported. Never throws. */
export async function adonisTransmitPackageAvailable(): Promise<boolean> {
  try {
    await import('@adonisjs/transmit')
    return true
  } catch {
    return false
  }
}

/**
 * Forwards `AiEvent`s to `@adonisjs/transmit`.
 *
 * - `app.container.make('transmit')`; `transmit.broadcast(channel, event)`.
 * - `channelFor`: string or `(event) => channel | null | undefined`; `null` / `undefined` / `''` skips.
 * - `channelFor` defaults to `'ai'`.
 * - Composes with, never replaces, `emitterObserver`; `transmitObserver` still does the actual forwarding.
 * - Observer errors (`channelFor`, `broadcast`, transmit resolution) are swallowed.
 * - No-op when `@adonisjs/transmit` is missing, `transmit` is missing, `broadcast` is unavailable, or app is in `warmup`.
 */
export async function adonisTransmitObserver(
  app: AiTransmitApp,
  channelFor: AiTransmitChannelFor = DEFAULT_AI_TRANSMIT_CHANNEL
): Promise<AiObserver> {
  if (warmup(app)) return noopObserver
  if (!(await adonisTransmitPackageAvailable())) return noopObserver

  let transmit: unknown
  try {
    transmit = await containerMake(app, TRANSMIT_BINDING)
  } catch {
    return noopObserver
  }

  if (!transmit || typeof (transmit as Partial<AdonisTransmit>).broadcast !== 'function') return noopObserver

  return transmitObserver(transmit as TransmitLike, channelFor)
}

/**
 * Fan an event out to several observers. Accepts `composeAiObservers(a, b, c)` or `composeAiObservers([a, b, c])`.
 * Observers run in order; `null` / `undefined` are skipped; any observer error is swallowed; `emitterObserver` events
 * are not removed, replaced, or renamed. With no observers this is a no-op.
 */
export function composeAiObservers(...observers: Array<AiObserver | AiObserver[] | null | undefined>): AiObserver {
  const list = observers.flatMap((observer) => {
    if (!observer) return []
    return Array.isArray(observer) ? observer : [observer]
  })

  return {
    async emit(event: AiEvent) {
      for (const observer of list) {
        if (!observer || typeof observer.emit !== 'function') continue
        try {
          await observer.emit(event)
        } catch {
          // Observer errors are swallowed.
        }
      }
    },
  }
}

/**
 * Register `@adonisjs/transmit` routes (`GET __transmit/events`, `POST __transmit/subscribe`, `POST __transmit/unsubscribe`).
 *
 * - `app.container.make('transmit')`, `app.container.make('router')`.
 * - `transmit.registerRoutes(routeHandlerModifier?)`; `routeHandlerModifier` receives one `Route`, applied to all 3.
 * - **The first argument is a route modifier, not a router**; the router was passed at `TransmitAdonisAdapter` construction.
 * - No-op in `warmup`, when optional `@adonisjs/transmit` is missing, or when `transmit` / `registerRoutes` is missing.
 * - App-owned `start/routes` usually calls this; the kit provider only calls it when `transmit.registerRoutes===true`.
 */
export async function registerAiTransmitRoutes(
  app: AiTransmitApp,
  routeHandlerModifier?: AiTransmitRouteHandlerModifier
): Promise<void> {
  if (warmup(app)) return
  if (!(await adonisTransmitPackageAvailable())) return

  let transmit: unknown
  try {
    transmit = await containerMake(app, TRANSMIT_BINDING)
  } catch {
    return
  }

  const registerRoutes = (transmit as Partial<TransmitAdonisAdapter> | null | undefined)?.registerRoutes
  if (typeof registerRoutes !== 'function') return

  // `@adonisjs/transmit` provider passes the router at construction. Resolve `router` for parity/warmup safety;
  // `registerRoutes` itself takes only an optional route modifier.
  try {
    await containerMake(app, ROUTER_BINDING)
  } catch {
    return
  }

  if (routeHandlerModifier) {
    registerRoutes.call(transmit, routeHandlerModifier)
  } else {
    registerRoutes.call(transmit)
  }
}
