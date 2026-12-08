/**
 * Optional `@adonisjs/auth` integration helpers.
 *
 * Nothing here imports `@adonisjs/auth` at runtime (or at type level): the peer stays optional and the package is
 * never required to use the kit. Types are structural mirrors of the authenticated-user / authenticator shapes, so
 * `ctx.auth`, `'auth.manager'`, `sessionGuard`, `withAuthFinder`, `@adonisjs/auth/services/main` and
 * `@adonisjs/auth/initialize_auth_middleware` keep working when the app has the package installed.
 *
 * AdonisJS 7 notes:
 * - `@adonisjs/auth` has no root `middleware` export. The middleware is
 *   `@adonisjs/auth/initialize_auth_middleware` (it resolves `'auth.manager'` from `ctx.containerResolver` and sets
 *   `ctx.auth = auth.createAuthenticator(ctx)`).
 * - `ctx.auth` is `Authenticator<KnownGuards>`: `auth.user`, `auth.authenticate()`, `auth.check()`, `auth.use()`,
 *   `auth.isAuthenticated`, `auth.getUserOrFail()`, `auth.defaultGuard`, `auth.authenticatedViaGuard`.
 */
import { containerHasBinding, containerMake, type ContainerResolverLike } from './container.js'

/** Container key of the `@adonisjs/auth` manager singleton (`@adonisjs/auth/services/main`). */
export const AUTH_MANAGER_KEY = 'auth.manager' as const

/** Minimal authenticated user shape: a Lucid `User` model or a plain object. */
export interface AuthUserLike {
  /** Primary key of the user (Lucid models expose it as `id`). */
  id?: string | number
  /** Alternative user id field. */
  userId?: string | number
  /** Lucid primary-key value (`$primaryKeyValue`) when `id` is not set. */
  $primaryKeyValue?: string | number
  /** Organization / tenant id, used for organization-scoped owners. */
  orgId?: string | number
  organizationId?: string | number
  tenantId?: string | number
  /** Organization object (`user.org.id`). */
  org?: { id?: string | number } | null
  [key: string]: unknown
}

/**
 * Minimal `ctx.auth` (`Authenticator<KnownGuards>`) shape. Only the members the kit reads are modeled; the real
 * `@adonisjs/auth` type has more.
 */
export interface AuthLike<User = AuthUserLike> {
  /** The authenticated user, set after `authenticate()` / `check()` / `getUserOrFail()`. */
  user?: User | null
  /** Whether the current request is authenticated (after an attempt). */
  readonly isAuthenticated?: boolean
  /** Whether authentication was attempted during this request. */
  readonly authenticationAttempted?: boolean
  /** Name of the guard that authenticated the request. */
  readonly authenticatedViaGuard?: string
  /** Name of the default guard. */
  readonly defaultGuard?: string
  /** Silently attempts authentication and returns whether it succeeded. */
  check?(): Promise<boolean>
  /** Attempts authentication and returns the user, or throws `E_UNAUTHORIZED_ACCESS`. */
  authenticate?(): Promise<User>
  /** Returns the already-authenticated user, or throws. */
  getUserOrFail?(): User
  /** Returns a known guard. */
  use?(guard?: string): unknown
}

/** Minimal HTTP context shape the auth helpers read (`ctx.auth`, `ctx.containerResolver`). */
export interface AuthContextLike<User = AuthUserLike> {
  auth?: AuthLike<User>
  containerResolver?: ContainerResolverLike
}

/** Minimal `'auth.manager'` (`AuthManager<KnownGuards>`) shape. */
export interface AuthManagerLike {
  readonly defaultGuard?: string
  createAuthenticator?(ctx: unknown): unknown
}

/** Resolves the owner key for an authenticated user. Async resolvers are awaited by `ScopedAiMiddleware`. */
export type OwnerResolver<User = AuthUserLike> = (
  ctx: AuthContextLike<User>,
  user: User | undefined
) => string | undefined | null | Promise<string | undefined | null>

/** Options of the default `ownerFor` resolver. */
export interface AuthOwnerOptions {
  /** Prefix of user owners. Default `'user'` (`user:<id>`). */
  userPrefix?: string
  /** Prefix of organization owners. Default `'org'` (`org:<id>`). */
  orgPrefix?: string
  /** Prefer the organization id over the user id when the user has one. Default `false`. */
  preferOrg?: boolean
}

/** Coerce an id-ish value to a non-empty string. */
function idString(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() === '' ? undefined : value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'bigint') return String(value)
  return undefined
}

/** The user id: `id`, `userId`, `$primaryKeyValue`, or `getUserId()`. */
export function authUserId(user: AuthUserLike | null | undefined): string | undefined {
  if (!user) return undefined
  const getter = (user as { getUserId?: () => unknown }).getUserId
  if (typeof getter === 'function') {
    const fromGetter = idString(getter.call(user))
    if (fromGetter !== undefined) return fromGetter
  }
  return idString(user.id) ?? idString(user.userId) ?? idString(user.$primaryKeyValue)
}

/** The organization / tenant id: `orgId`, `organizationId`, `tenantId`, or `org.id`. */
export function authOrgId(user: AuthUserLike | null | undefined): string | undefined {
  if (!user) return undefined
  return (
    idString(user.orgId) ??
    idString(user.organizationId) ??
    idString(user.tenantId) ??
    idString(user.org?.id)
  )
}

/**
 * Default owner resolver: `user:<id>` (or `org:<id>` when `preferOrg` is set and the user has an organization id;
 * the organization id is also used when the user has no id). Returns `undefined` when the user has neither.
 */
export function ownerFor<User = AuthUserLike>(
  _ctx: AuthContextLike<User> | null | undefined,
  user: User | undefined,
  options: AuthOwnerOptions = {}
): string | undefined {
  const userLike = user as AuthUserLike | undefined
  const userId = authUserId(userLike)
  const orgId = authOrgId(userLike)
  const userPrefix = options.userPrefix ?? 'user'
  const orgPrefix = options.orgPrefix ?? 'org'
  if (options.preferOrg === true && orgId !== undefined) return `${orgPrefix}:${orgId}`
  if (userId !== undefined) return `${userPrefix}:${userId}`
  if (orgId !== undefined) return `${orgPrefix}:${orgId}`
  return undefined
}

/**
 * The authenticated user of `ctx.auth`, or `undefined`. Reads `auth.user`; when it is not loaded, silently
 * attempts `auth.check()`; as a last resort calls `auth.getUserOrFail()` and swallows its unauthorized error.
 * No-op when `ctx.auth` is absent (no auth middleware).
 */
export async function authUser<User = AuthUserLike>(
  ctx: AuthContextLike<User> | null | undefined
): Promise<User | undefined> {
  const auth = ctx?.auth
  if (!auth) return undefined
  if (auth.user !== undefined && auth.user !== null) return auth.user
  if (typeof auth.check === 'function') {
    try {
      if (await auth.check()) return auth.user ?? undefined
    } catch {
      // unauthenticated; fall through
    }
  }
  if (typeof auth.getUserOrFail === 'function') {
    try {
      return auth.getUserOrFail()
    } catch {
      // not authenticated
    }
  }
  return undefined
}

/**
 * Resolve `'auth.manager'` (`@adonisjs/auth/services/main`) when the app has it.
 * Returns `undefined` instead of throwing when `@adonisjs/auth` is not installed/registered.
 */
export async function authManager<T = AuthManagerLike>(app: unknown): Promise<T | undefined> {
  try {
    if (!containerHasBinding(app, AUTH_MANAGER_KEY)) return undefined
    return await containerMake<T>(app, AUTH_MANAGER_KEY)
  } catch {
    return undefined
  }
}

/** Minimal guard factory shape (`(ctx) => GuardContract<User>`). */
export type GuardFactoryLike<User = unknown> = (ctx: unknown) => {
  user?: User
  getUserOrFail?(): User
  [key: symbol]: unknown
}

/** Converts a union to an intersection. */
type UnionToIntersection<U> = (U extends unknown ? (k: U) => void : never) extends (k: infer I) => void ? I : never

/** The event map a guard factory exposes through its known-events symbol, when it has one. */
type GuardEventsOf<Factory> = Factory extends (...args: unknown[]) => infer Guard
  ? Guard extends { [knownEvents: symbol]: infer Events }
    ? Events
    : never
  : never

/**
 * Structural mirror of `@adonisjs/auth` `InferAuthEvents<KnownAuthenticators>`: the intersection of the event maps
 * of the configured guards. Type-only; it never imports the optional package. When a guard does not expose an event
 * map (a plain structural factory), it contributes `never`.
 */
export type InferAuthEvents<KnownAuthenticators extends Record<string, GuardFactoryLike<unknown>>> =
  UnionToIntersection<
    {
      [K in keyof KnownAuthenticators]: GuardEventsOf<KnownAuthenticators[K]>
    }[keyof KnownAuthenticators]
  >
