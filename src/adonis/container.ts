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
  /** Register a value isolated to this resolver. Adonis uses it for per-request values (`ctx.containerResolver`). */
  bindValue?(binding: ContainerKey, value: unknown): void
  /** Whether this resolver (or the container it came from) has a binding. */
  hasBinding?(binding: ContainerKey): boolean
}

/** Predicate passed to `container.if(...)` / `container.conditionalBinding(...)`. */
export type ContainerBindingCondition = (
  resolver: ContainerResolverLike,
  runtimeValues?: unknown[],
  parent?: unknown
) => boolean | Promise<boolean>

/** Factory passed to `container.if(...).bind/singleton` and `container.when(...).asksFor(...).provide(...)`. */
export type ContainerBindingResolver = (
  resolver: ContainerResolverLike,
  runtimeValues?: unknown[]
) => unknown | Promise<unknown>

/** Fluent `container.if(condition)` builder (`@adonisjs/fold` `ConditionalBindingsBuilder`). */
export interface ConditionalBindingsBuilderLike {
  bind(binding: ContainerKey, resolver: ContainerBindingResolver): unknown
  singleton(binding: ContainerKey, resolver: ContainerBindingResolver): unknown
}

/** Fluent `container.when(parent).asksFor(binding)` builder (`@adonisjs/fold` `ContextBindingsBuilder`). */
export interface ContextualBindingsBuilderLike {
  asksFor(binding: ContainerKey): { provide(resolver: ContainerBindingResolver): unknown }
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
  /** Register a conditional binding (`container.if(condition).bind/singleton`). */
  if?(condition: ContainerBindingCondition): ConditionalBindingsBuilderLike
  /** Register a contextual binding (`container.when(parent).asksFor(binding).provide(...)`). */
  when?(parent: unknown): ContextualBindingsBuilderLike
  /** Register one conditional binding directly (`container.conditionalBinding(...)`). */
  conditionalBinding?(
    condition: ContainerBindingCondition,
    binding: ContainerKey,
    resolver: ContainerBindingResolver,
    isSingleton?: boolean
  ): void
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

/**
 * `container.createResolver()`: a fresh `@adonisjs/fold` `ContainerResolver` (isolated per-request
 * values). Prefers `createResolver` over the `containerResolver` alias; falls back to `containerResolver`.
 */
export function containerCreateResolver(app: unknown): ContainerResolverLike | undefined {
  const container = aiContainer(app)
  try {
    if (typeof container.createResolver === 'function') return container.createResolver()
  } catch {
    // fall through to the alias
  }
  return containerResolver(app)
}

/** Bind `value` on a per-request resolver (`ctx.containerResolver`), isolated from the root container. */
export function containerResolverBindValue(
  resolver: ContainerResolverLike | undefined,
  binding: ContainerKey,
  value: unknown
): boolean {
  if (!resolver || typeof resolver.bindValue !== 'function') return false
  try {
    resolver.bindValue(binding, value)
    return true
  } catch {
    return false
  }
}

/** Whether `resolver` has a binding for `binding` (when the resolver exposes `hasBinding`). */
export function containerResolverHasBinding(
  resolver: ContainerResolverLike | undefined,
  binding: ContainerKey
): boolean {
  if (!resolver || typeof resolver.hasBinding !== 'function') return false
  try {
    return resolver.hasBinding(binding)
  } catch {
    return false
  }
}

/** `container.if(condition)` builder; `undefined` when the container has no conditional bindings. */
export function containerIf(app: unknown, condition: ContainerBindingCondition): ConditionalBindingsBuilderLike | undefined {
  try {
    return aiContainer(app).if?.(condition)
  } catch {
    return undefined
  }
}

/** `container.when(parent)` builder; `undefined` when the container has no contextual bindings. */
export function containerWhen(app: unknown, parent: unknown): ContextualBindingsBuilderLike | undefined {
  try {
    return aiContainer(app).when?.(parent)
  } catch {
    return undefined
  }
}

/**
 * Register one conditional binding (`container.conditionalBinding(condition, binding, resolver, isSingleton)`).
 * Returns whether it was registered. Conditions are evaluated on every resolution by `@adonisjs/fold`.
 */
export function containerConditionalBinding(
  app: unknown,
  condition: ContainerBindingCondition,
  binding: ContainerKey,
  resolver: ContainerBindingResolver,
  isSingleton = false
): boolean {
  const container = aiContainer(app)
  if (typeof container.conditionalBinding !== 'function') return false
  try {
    container.conditionalBinding(condition, binding, resolver, isSingleton)
    return true
  } catch {
    return false
  }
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

/** Snapshot of the original `'ai'` binding captured before `bindAi` overrides it. */
interface AiBindingSnapshot {
  /** Whether `'ai'` had a binding before we overrode it. */
  hadBinding: boolean
  /** Original value resolved before overriding; `ok:false` if it could not be captured. */
  original: { ok: boolean; value?: unknown }
}

/**
 * Original `'ai'` snapshots keyed by container, as a stack: nested `bindAi` calls (for example
 * `withFakeAi` inside another `withFakeAi`) each restore only their own snapshot.
 */
const aiBindingSnapshots = new WeakMap<object, AiBindingSnapshot[]>()

/** In-flight `bindAi` promises keyed by container, so `restoreAi`/`resetAi` can await them. */
const aiBindingPending = new WeakMap<object, Promise<void>>()

/** Snapshot key for a container object. */
function snapshotKey(container: AiContainer): object {
  return container as unknown as object
}

/**
 * Override the `'ai'` binding with `ai`.
 *
 * Snapshots the original `'ai'` binding (hadBinding + resolved original value) **before**
 * `container.bindValue('ai', ai)`. `container.swap` is class-only and is never used on `'ai'`.
 * Restore with `restoreAi(app)` / `resetAi(app)`.
 */
export function bindAi(app: unknown, ai: unknown): Promise<void> {
  const container = aiContainer(app)
  const key = snapshotKey(container)
  const pending = (async () => {
    const hadBinding = containerHasBinding(app, AI_CONTAINER_KEY)
    let original: { ok: boolean; value?: unknown } = { ok: false }
    if (hadBinding && typeof container.make === 'function') {
      try {
        // Resolve original BEFORE adding our bindValue override. An `undefined` value is not restorable:
        // rebinding `'ai'` to `undefined` would break `make('ai')` for the container owner.
        const value = await container.make(AI_CONTAINER_KEY)
        original = value === undefined ? { ok: false } : { ok: true, value }
      } catch {
        original = { ok: false }
      }
    }
    const stack = aiBindingSnapshots.get(key) ?? []
    stack.push({ hadBinding, original })
    aiBindingSnapshots.set(key, stack)
    containerBindValue(app, AI_CONTAINER_KEY, ai)
  })()
  aiBindingPending.set(key, pending)
  const clear = () => {
    if (aiBindingPending.get(key) === pending) aiBindingPending.delete(key)
  }
  pending.then(clear, clear)
  return pending
}

/**
 * Restore the original `'ai'` binding.
 *
 * Calls `container.restore('ai')` (removes swaps; no-op when there is nothing to restore);
 * `container.restoreAll()` only as a fallback when `restore` is unavailable, because on
 * `@adonisjs/fold` it clears every swap, including unrelated ones. Then restores the snapshot
 * taken by `bindAi`: re-binds the original `'ai'` value via `container.bindValue('ai', original)`.
 *
 * Residual no-public-unbind note: on `@adonisjs/fold`, `bindValue` adds a `#bindingValues` entry
 * and `restore`/`restoreAll` only clear `#swaps`, and there is no public unbind. Restoring the
 * original **value** via `container.bindValue('ai', original)` makes `make('ai')` return the
 * original again. When `'ai'` had no original binding, a real fold container has no public API to
 * remove the added `'ai'` entry; on containers without an unbind, `restore`/`restoreAll` is the
 * best available reset and any added value is left for the container owner to clear. `container.swap`
 * is class-only and is never called on `'ai'`.
 */
export async function restoreAi(app: unknown): Promise<void> {
  const container = aiContainer(app)
  // If a `bindAi` is still in flight, await it before restoring.
  const pending = aiBindingPending.get(snapshotKey(container))
  if (pending) {
    try {
      await pending
    } catch {
      // ignore failed bind; still restore
    }
  }
  let restored = false
  try {
    if (typeof container.restore === 'function') {
      container.restore(AI_CONTAINER_KEY)
      restored = true
    }
  } catch {
    // ignore
  }
  // `@adonisjs/fold` `restoreAll()` clears EVERY swap, including unrelated ones from other packages.
  // It is only a fallback for containers without `restore`.
  if (!restored) {
    try {
      container.restoreAll?.()
    } catch {
      // ignore
    }
  }
  restoreOriginalAi(container)
}

/**
 * Reset the `'ai'` binding: `restoreAi(app)` (`container.restore('ai')` + `container.restoreAll()`)
 * and restores any original `'ai'` snapshot; clears our snapshot. Never swaps `'ai'`.
 */
export async function resetAi(app: unknown): Promise<void> {
  await restoreAi(app)
}

/** Re-bind the snapshotted original `'ai'` value if we captured one. */
function restoreOriginalAi(container: AiContainer): void {
  const key = snapshotKey(container)
  const stack = aiBindingSnapshots.get(key)
  const snapshot = stack?.pop()
  if (stack && stack.length === 0) aiBindingSnapshots.delete(key)
  if (!snapshot) return
  if (snapshot.hadBinding && snapshot.original.ok) {
    try {
      container.bindValue?.(AI_CONTAINER_KEY, snapshot.original.value)
    } catch {
      // ignore containers that reject restoring
    }
  }
  // !snapshot.hadBinding: nothing to restore; `container.restore`/`restoreAll` already called.
  // On @adonisjs/fold there is no public unbind for `#bindingValues`, so a freshly added `'ai'`
  // entry cannot be programmatically removed here; original-value restoration covers the real case.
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
