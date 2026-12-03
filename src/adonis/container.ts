import type { BindingKey } from '@adonisjs/core/types/container'

/** Container key: a string, a symbol, or a class constructor. */
export type ContainerKey = BindingKey

/** The `'ai'` container key the service provider binds the `AiManager` under. */
export const AI_CONTAINER_KEY = 'ai' as const

/** Callback registered with `container.resolving`. */
export interface ContainerResolvingCallback {
  (value: unknown, resolver: unknown): unknown | Promise<unknown>
}

/** Minimal `ContainerResolver` shape (`container.createResolver()` / `containerResolver()`). */
export interface ContainerResolverLike {
  make(binding: ContainerKey, runtimeValues?: unknown[]): Promise<unknown>
}

/**
 * Minimal AdonisJS container surface the kit relies on. Every method is optional at runtime;
 * helpers no-op (or fall back) when a container does not provide it.
 *
 * The kit never calls `container.swap(...)` on a string key: `swap` is class-only in AdonisJS.
 * For the string `'ai'` key it uses `container.bindValue('ai', ...)` + `container.restore('ai')`.
 */
export interface AiContainer {
  /** Register a singleton factory. */
  singleton?(binding: ContainerKey, resolver: (resolver: ContainerResolverLike, runtimeValues?: unknown[]) => unknown | Promise<unknown>): unknown
  /** Register a factory binding. */
  bind?(binding: ContainerKey, resolver: (resolver: ContainerResolverLike, runtimeValues?: unknown[]) => unknown | Promise<unknown>): unknown
  /** Bind a ready-made value. */
  bindValue(binding: ContainerKey, value: unknown): void
  /** Register an alias. `alias` is a string/symbol; `value` is the target binding. */
  alias?(alias: string | symbol, value: ContainerKey): void
  /** Register a callback run after a binding is resolved. */
  resolving?(binding: ContainerKey, callback: ContainerResolvingCallback): void
  /** Whether a binding exists. */
  hasBinding?(binding: ContainerKey): boolean
  /** Remove a swap (and any override the container supports) for a binding. */
  restore?(binding: ContainerKey): void
  /** Remove all swaps (optionally only for `bindings`). */
  restoreAll?(bindings?: ContainerKey[]): void
  /** Resolve a binding. */
  make?(binding: ContainerKey, runtimeValues?: unknown[]): Promise<unknown>
  /** Class-only swap; never called by this kit on string keys. */
  swap?(binding: ContainerKey, resolver: unknown): void
  /** Create a standalone resolver. */
  createResolver?(): ContainerResolverLike
  /** Create a standalone resolver. */
  containerResolver?(): ContainerResolverLike
}

/** Minimal app shape; anything with `.container`, or a container itself. */
interface ContainerApp {
  container?: AiContainer
}

/** Returns `app.container`. If `app` itself is a container, returns `app`. */
export function aiContainer(app: unknown): AiContainer {
  const anyApp = app as ContainerApp | AiContainer | null | undefined
  const container = (anyApp as ContainerApp | null | undefined)?.container
  if (container) return container
  if (
    anyApp &&
    (typeof (anyApp as AiContainer).make === 'function' ||
      typeof (anyApp as AiContainer).bindValue === 'function' ||
      typeof (anyApp as AiContainer).hasBinding === 'function' ||
      typeof (anyApp as AiContainer).containerResolver === 'function' ||
      typeof (anyApp as AiContainer).createResolver === 'function')
  ) {
    return anyApp as AiContainer
  }
  return {} as AiContainer
}

/** Create a standalone container resolver (`container.createResolver()` / `containerResolver()`). */
export function containerResolver(app: unknown): ContainerResolverLike | undefined {
  const container = aiContainer(app)
  try {
    if (typeof container.containerResolver === 'function') return container.containerResolver()
    if (typeof container.createResolver === 'function') return container.createResolver()
  } catch {
    return undefined
  }
  return undefined
}

/** Bind a ready-made value for `key`. */
export function containerBindValue(app: unknown, key: ContainerKey, value: unknown): void {
  const container = aiContainer(app)
  try {
    container.bindValue?.(key, value)
  } catch {
    // ignore containers that reject unknown keys
  }
}

/** Register an alias `from` -> `to`. */
export function containerAlias(app: unknown, from: string | symbol, to: ContainerKey): void {
  const container = aiContainer(app)
  try {
    container.alias?.(from, to)
  } catch {
    // ignore containers that reject unknown keys
  }
}

/** Register a callback run after `key` is resolved. */
export function containerResolving(app: unknown, key: ContainerKey, cb: ContainerResolvingCallback): void {
  const container = aiContainer(app)
  try {
    container.resolving?.(key, cb)
  } catch {
    // ignore containers that reject unknown keys
  }
}

/** Whether `key` has a binding. */
export function containerHasBinding(app: unknown, key: ContainerKey): boolean {
  const container = aiContainer(app)
  try {
    return typeof container.hasBinding === 'function' ? container.hasBinding(key) : false
  } catch {
    return false
  }
}

/**
 * Resolve `key`. Supports `app.container.make(...)` and falls back to `containerResolver().make(...)`.
 *
 * `key` may be any AdonisJS binding key present on the app, including
 * `'lucid.db'`, `'emitter'`, `'logger'`, `'transmit'`, `'auth.manager'`, `'queue.manager'`,
 * `'redis'`, `'app'`, `'router'`, `'migrator'`, `'ai'`. Check `containerHasBinding(app, key)` first
 * for optional services (`@adonisjs/lucid`, `@adonisjs/transmit`, `@adonisjs/auth`, `@adonisjs/queue`, `@adonisjs/redis`).
 */
export async function containerMake<T = unknown>(app: unknown, key: ContainerKey, runtimeValues?: unknown[]): Promise<T> {
  const container = aiContainer(app)
  if (typeof container.make === 'function') {
    return (await container.make(key, runtimeValues)) as T
  }
  const resolver = containerResolver(container)
  if (resolver && typeof resolver.make === 'function') {
    return (await resolver.make(key, runtimeValues)) as T
  }
  throw new Error(`Cannot resolve container binding "${String(key)}": no make/containerResolver available`)
}

/** Override the `'ai'` binding with `ai`. Restore with `restoreAi(app)` or `resetAi(app)`. */
export function bindAi(app: unknown, ai: unknown): void {
  containerBindValue(app, AI_CONTAINER_KEY, ai)
}

/** Restore the original `'ai'` binding (`container.restore('ai')`). */
export function restoreAi(app: unknown): void {
  const container = aiContainer(app)
  try {
    container.restore?.(AI_CONTAINER_KEY)
  } catch {
    // ignore
  }
}

/**
 * Reset the `'ai'` binding: `restoreAi(app)` plus `container.restoreAll()`.
 * Never swaps `'ai'`; safe to call in tests and warmup.
 */
export function resetAi(app: unknown): void {
  const container = aiContainer(app)
  restoreAi(app)
  try {
    container.restoreAll?.()
  } catch {
    // ignore
  }
}

/** Callback registered with `app.terminating`. */
export type TerminatingCallback = (app: unknown) => void | Promise<void>

/** Register a hook called before the app terminates (`app.terminating(cb)`). */
export function terminating(app: unknown, cb: TerminatingCallback): void {
  const anyApp = app as { terminating?: (cb: TerminatingCallback) => unknown } | null | undefined
  try {
    if (typeof anyApp?.terminating === 'function') anyApp.terminating(cb)
  } catch {
    // app already terminating / unavailable
  }
}
