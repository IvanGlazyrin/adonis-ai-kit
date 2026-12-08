/**
 * Per-request AI scoping for AdonisJS.
 *
 * `ScopedAiMiddleware` reads the authenticated user from `ctx.auth` (optional `@adonisjs/auth`), derives an opaque
 * conversation owner (`user:<id>` by default, `org:<id>` for organizations), and binds a `ScopedAiManager` on
 * `ctx.containerResolver` - never on the root container. The root `'ai'` binding is untouched (no `container.swap`).
 *
 * Explicit call options always win: the middleware only supplies `ScopedAiManager.withDefaults(...)` defaults, so a
 * call that passes `provider` / `model` / `models` keeps them (`mergeAiDefaults` precedence).
 *
 * `ctx.auth` is absent when `@adonisjs/auth` is not installed or its middleware did not run: the middleware is then a
 * no-op and just calls `next()`.
 */
import type { AuthContextLike, AuthOwnerOptions, AuthUserLike, OwnerResolver } from '../adonis/auth.js'
import { authUser, ownerFor } from '../adonis/auth.js'
import type { ContainerKey, ContainerResolverLike } from '../adonis/container.js'
import { containerResolverBindValue } from '../adonis/container.js'
import { AiException } from '../errors.js'
import type { ResolvedModel } from '../models/types.js'
import type { AiDefaults } from '../types.js'
import { mergeConversationDefaults, ScopedAiManager, type RootAiManager } from './scoped_manager.js'

/** Container key of the per-request manager on `ctx.containerResolver` (the root `'ai'` binding is not touched). */
export const SCOPED_AI_CONTAINER_KEY = 'ai' as const

/** Thrown when BYOK is configured but yields no usable provider/model. */
export const NO_ENABLED_MODELS_MESSAGE =
  'No enabled LLM provider keys are configured for this user. Enable a provider with an api_key and select a model, or fall back to environment credentials.'

/** Options of `ScopedAiMiddleware`. */
export interface ScopedAiMiddlewareOptions<User = AuthUserLike> {
  /**
   * Defaults layered onto the per-request `ScopedAiManager` (or a function of the request/user).
   * Explicit call options still win.
   */
  defaults?: AiDefaults | ((ctx: AuthContextLike<User>, user: User | undefined) => AiDefaults | Promise<AiDefaults>)
  /** Owner resolver. Default: `ownerFor` (`user:<id>`, `org:<id>` with `ownerOptions.preferOrg`). */
  owner?: OwnerResolver<User>
  /** Options of the default owner resolver (`userPrefix`, `orgPrefix`, `preferOrg`). */
  ownerOptions?: AuthOwnerOptions
  /** Per-request container key. Default `'ai'`. */
  key?: ContainerKey
  /** Resolve the root manager. Default: `ctx.containerResolver.make('ai')`. */
  resolveManager?: (ctx: AuthContextLike<User>) => RootAiManager | Promise<RootAiManager>
  /**
   * Optional per-user model chain (BYOK), for example `selectLlmChainForUser(userId, { service })` or
   * `userModelResolver(service)(userId)`. Only called when a user is authenticated. `null` keeps the
   * configured/env fallback; `[]` is a configuration error. A non-empty chain takes precedence over
   * `defaults.models`; an explicit call `models` still wins.
   */
  resolveModels?: (
    ctx: AuthContextLike<User>,
    user: User | undefined
  ) => ResolvedModel[] | null | Promise<ResolvedModel[] | null>
  /** Throw when `resolveModels` returns `[]`. Default `true` (a configured but unusable BYOK is an error). */
  failOnEmptyModels?: boolean
}

/** Minimal context shape: auth (optional), per-request resolver and the usual HTTP fields are left untouched. */
export interface ScopedAiContextLike<User = AuthUserLike> extends AuthContextLike<User> {
  containerResolver?: ContainerResolverLike
}

/**
 * Binds a per-request `ScopedAiManager` on `ctx.containerResolver` with the authenticated owner and optional
 * defaults/BYOK models. Register it after `@adonisjs/auth/initialize_auth_middleware` (or a silent variant).
 * Running it twice in one request is a no-op: an already scoped `'ai'` binding is kept.
 *
 * ```ts
 * router.use([() => import('#middleware/ai_scope_middleware')])
 * ```
 */
export class ScopedAiMiddleware<User = AuthUserLike> {
  private readonly options: ScopedAiMiddlewareOptions<User>

  constructor(options: ScopedAiMiddlewareOptions<User> = {}) {
    this.options = options
  }

  async handle(ctx: ScopedAiContextLike<User>, next: () => Promise<void> | void): Promise<void> {
    const resolver = ctx.containerResolver
    // No auth middleware (or no request resolver): nothing to scope, leave the root binding alone.
    if (!ctx.auth || !resolver) {
      await next()
      return
    }

    const resolved = this.options.resolveManager
      ? await this.options.resolveManager(ctx)
      : ((await resolver.make('ai')) as RootAiManager)
    // Nested/repeated middleware: the request is already scoped. Keep the existing binding (run it once).
    if (resolved instanceof ScopedAiManager) {
      await next()
      return
    }
    const root = resolved

    const user = await authUser(ctx)
    const owner = this.options.owner
      ? await this.options.owner(ctx, user)
      : ownerFor(ctx, user, this.options.ownerOptions)

    const configured =
      typeof this.options.defaults === 'function'
        ? await this.options.defaults(ctx, user)
        : (this.options.defaults ?? {})

    // BYOK is per user: a guest request (initialize_auth_middleware sets ctx.auth, but no user) skips it.
    const models =
      user && this.options.resolveModels ? await this.options.resolveModels(ctx, user) : undefined
    if (models && models.length === 0 && this.options.failOnEmptyModels !== false) {
      throw new AiException(NO_ENABLED_MODELS_MESSAGE, 'E_AI_NO_ENABLED_KEYS')
    }

    // Owner is a base value: an explicit `defaults.conversation` (or a call option, later) wins per field.
    const conversation = mergeConversationDefaults(
      owner ? { owner } : undefined,
      configured.conversation
    )
    // The per-user BYOK chain is authoritative over `defaults.models`; explicit call `models` still wins later.
    const scoped = new ScopedAiManager(root, {}).withDefaults({
      ...configured,
      ...(models && models.length > 0 ? { models } : {}),
      ...(conversation ? { conversation } : {}),
    })

    // Per-request resolver binding: isolated from the root container. Never `container.swap('ai')`.
    containerResolverBindValue(resolver, this.options.key ?? SCOPED_AI_CONTAINER_KEY, scoped)
    await next()
  }
}
