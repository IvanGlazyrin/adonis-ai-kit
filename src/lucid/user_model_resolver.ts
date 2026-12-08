/**
 * BYOK (bring your own key) model-chain resolution for per-user LLM credentials.
 *
 * `@adonisjs/lucid` stays optional and lazy: the database is resolved through `resolveLucidDatabase` only when a
 * resolver actually runs. The core (`DbLlmConfigService`) depends on a tiny structural query surface, so it can be
 * used with a real Lucid `Database`, a `ctx.containerResolver` value, or a fake in tests.
 *
 * Contract (`ResolvedModel[] | null`):
 * - `null` - the user has no BYOK configuration at all: keep the app/env fallback (`resolver`, `languageModels`,
 *   `defaultModels`, provider keys).
 * - `[]` - the user configured providers but none is usable (no enabled provider, no API key, no model): this is a
 *   configuration error, not a fallback. `selectLlmChainForUser` throws a clear error for it.
 * - non-empty - the ordered chain; each entry carries `credentialKey` `key:<provider id>` so the circuit breaker is
 *   per credential (`breakerKeyFor`).
 *
 * Secrets: `api_key` is only copied into `ResolvedModel.apiKey`; it is never logged. Use `providerSecret` /
 * `serializeUserLlmProvider` for output.
 */
import { AiException } from '../errors.js'
import type { ResolvedModel } from '../models/types.js'
import { credentialKey } from '../models/keys.js'
import { LucidUnavailableError, resolveLucidDatabase } from './lucid_resolving.js'
import {
  providerApiKey,
  userLlmModelFromRow,
  userLlmProviderFromRow,
  USER_LLM_MODELS_TABLE,
  USER_LLM_PROVIDERS_TABLE,
  type UserLlmModel,
  type UserLlmProvider,
  type UserLlmRow,
} from './user_providers.js'

/** Message used when a user has BYOK providers but no enabled, usable key/model. */
export const NO_ENABLED_KEYS_MESSAGE =
  'No enabled LLM provider keys are configured for this user. Enable a provider in user_llm_providers (with an api_key) and select a model in user_llm_models, or fall back to environment credentials.'

/** Minimal thenable query builder used by `DbLlmConfigService` (a `@adonisjs/lucid` / knex query). */
export interface UserLlmQueryLike extends PromiseLike<UserLlmRow[]> {
  where(column: string, value: unknown): UserLlmQueryLike
  whereIn(column: string, values: unknown[]): UserLlmQueryLike
  orderBy(column: string, direction?: 'asc' | 'desc'): UserLlmQueryLike
  first(): Promise<UserLlmRow | null | undefined>
}

/** Minimal database surface (`@adonisjs/lucid` `Database`, or `ctx.containerResolver` when it exposes `from`). */
export interface UserLlmDbLike {
  from(table: string): UserLlmQueryLike
}

/** Options of `DbLlmConfigService`. */
export interface DbLlmConfigServiceOptions {
  /** Database, or a lazy factory (for example `() => resolveLucidDatabase(ctx.containerResolver)`). */
  db: UserLlmDbLike | (() => UserLlmDbLike | Promise<UserLlmDbLike>)
  /** Default `user_llm_providers`. */
  providersTable?: string
  /** Default `user_llm_models`. */
  modelsTable?: string
}

/** Options shared by the app-aware helpers (`@adonisjs/lucid` is optional). */
export interface UserModelChainOptions {
  /** App (or container/resolver) used to resolve `lucid.db` lazily. */
  app?: unknown
  /** Database directly, or a lazy factory. */
  db?: UserLlmDbLike | (() => UserLlmDbLike | Promise<UserLlmDbLike>)
  /** An existing service (wins over `app`/`db`). */
  service?: DbLlmConfigService
  providersTable?: string
  modelsTable?: string
  /** Throw a clear `LucidUnavailableError` when no Lucid database is available. Default `false` (`null`). */
  required?: boolean
}

/** Resolves a user's model chain: `null` = no config, `[]` = configured but unusable. */
export type UserModelResolver = (userId: string | number) => Promise<ResolvedModel[] | null>

/** Sort providers: default first, then lower `priority`, then id. */
function compareProviders(a: UserLlmProvider, b: UserLlmProvider): number {
  if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1
  if (a.priority !== b.priority) return a.priority - b.priority
  return String(a.id).localeCompare(String(b.id), undefined, { numeric: true })
}

/** Sort models: default first, then favorites by `favoriteOrder`, then id. */
function compareModels(a: UserLlmModel, b: UserLlmModel): number {
  if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1
  if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1
  if (a.isFavorite && b.isFavorite) {
    const order = (a.favoriteOrder ?? Number.MAX_SAFE_INTEGER) - (b.favoriteOrder ?? Number.MAX_SAFE_INTEGER)
    if (order !== 0) return order
  }
  return String(a.id).localeCompare(String(b.id), undefined, { numeric: true })
}

/**
 * Reads `user_llm_providers` / `user_llm_models` through a Lucid database and builds an ordered `ResolvedModel[]`.
 * Never logs API keys.
 */
export class DbLlmConfigService {
  readonly providersTable: string
  readonly modelsTable: string
  private readonly options: DbLlmConfigServiceOptions

  constructor(options: DbLlmConfigServiceOptions) {
    this.options = options
    this.providersTable = options.providersTable ?? USER_LLM_PROVIDERS_TABLE
    this.modelsTable = options.modelsTable ?? USER_LLM_MODELS_TABLE
  }

  private async db(): Promise<UserLlmDbLike> {
    const { db } = this.options
    return typeof db === 'function' ? await db() : db
  }

  /** Every provider row of the user (enabled or not), normalized. */
  async providersForUser(userId: string | number): Promise<UserLlmProvider[]> {
    const rows = await (await this.db()).from(this.providersTable).where('user_id', userId)
    return rows.map(userLlmProviderFromRow)
  }

  /** Every model row of the given providers, normalized. */
  async modelsForProviders(providerIds: Array<string | number>): Promise<UserLlmModel[]> {
    if (providerIds.length === 0) return []
    const rows = await (await this.db()).from(this.modelsTable).whereIn('user_llm_provider_id', providerIds)
    return rows.map(userLlmModelFromRow)
  }

  /**
   * The user's ordered chain, or `null` when the user has no BYOK rows at all and `[]` when rows exist but no
   * provider is enabled with a usable API key and model.
   */
  async chainForUser(userId: string | number): Promise<ResolvedModel[] | null> {
    const providers = await this.providersForUser(userId)
    if (providers.length === 0) return null

    const usable = providers.filter(
      (provider) => provider.isEnabled !== false && providerApiKey(provider) !== undefined
    )
    if (usable.length === 0) return []

    const models = await this.modelsForProviders(usable.map((provider) => provider.id))
    if (models.length === 0) return []

    const chain: ResolvedModel[] = []
    for (const provider of [...usable].sort(compareProviders)) {
      const providerModels = models
        .filter((model) => String(model.userLlmProviderId) === String(provider.id))
        .sort(compareModels)
      for (const model of providerModels) {
        if (!provider.providerCatalogId || !model.modelCatalogId) continue
        chain.push({
          providerID: provider.providerCatalogId,
          modelID: model.modelCatalogId,
          apiKey: providerApiKey(provider),
          credentialKey: credentialKey(provider.id),
        })
      }
    }
    return chain
  }
}

/** The service for `options`, or `undefined` when none is configured. Throws only when `required` and no DB. */
async function serviceFor(options: UserModelChainOptions): Promise<DbLlmConfigService | undefined> {
  if (options.service) return options.service
  if (options.db) {
    return new DbLlmConfigService({
      db: options.db,
      providersTable: options.providersTable,
      modelsTable: options.modelsTable,
    })
  }
  if (options.app !== undefined) {
    return dbLlmConfigService(options.app, {
      required: options.required,
      providersTable: options.providersTable,
      modelsTable: options.modelsTable,
    })
  }
  if (options.required) {
    throw new LucidUnavailableError(
      `A Lucid database is required to resolve per-user LLM models; install and register @adonisjs/lucid or pass a "db"/"service".`
    )
  }
  return undefined
}

/**
 * Resolve a user's BYOK chain from an existing service, a database, or an app/container/resolver.
 * `null` when there is no configuration or no available database (unless `required`), `[]` when unusable.
 */
export async function resolveUserModelChain(
  userId: string | number,
  options: UserModelChainOptions = {}
): Promise<ResolvedModel[] | null> {
  const service = await serviceFor(options)
  if (!service) return null
  return service.chainForUser(userId)
}

/**
 * Like `resolveUserModelChain`, but a configured-but-unusable user (`[]`) throws `AiException`
 * (`E_AI_NO_ENABLED_KEYS`) instead of silently falling back. `null` returns `fallback` (default `null`).
 */
export async function selectLlmChainForUser(
  userId: string | number,
  options: UserModelChainOptions & { fallback?: ResolvedModel[] | null } = {}
): Promise<ResolvedModel[] | null> {
  const chain = await resolveUserModelChain(userId, options)
  if (chain === null) return options.fallback ?? null
  if (chain.length === 0) throw new AiException(NO_ENABLED_KEYS_MESSAGE, 'E_AI_NO_ENABLED_KEYS')
  return chain
}

/** Binds a `DbLlmConfigService` into a plain `(userId) => chain` resolver (`null` = no config). */
export function userModelResolver(service: DbLlmConfigService): UserModelResolver {
  return (userId) => service.chainForUser(userId)
}

/** Options of `dbLlmConfigService`. */
export interface DbLlmConfigServiceFromAppOptions {
  providersTable?: string
  modelsTable?: string
  /** Throw the Lucid error instead of returning `undefined`. Default `false`. */
  required?: boolean
  /** Injectable database resolver (defaults to `resolveLucidDatabase`). */
  resolveDb?: (app: unknown) => Promise<unknown>
}

/**
 * Build a `DbLlmConfigService` from an app/container/resolver, resolving `lucid.db` lazily.
 * Returns `undefined` when `@adonisjs/lucid` is not available (unless `required`).
 */
export async function dbLlmConfigService(
  app: unknown,
  options: DbLlmConfigServiceFromAppOptions = {}
): Promise<DbLlmConfigService | undefined> {
  try {
    const db = await (options.resolveDb ?? resolveLucidDatabase)(app)
    return new DbLlmConfigService({
      db: db as unknown as UserLlmDbLike,
      providersTable: options.providersTable,
      modelsTable: options.modelsTable,
    })
  } catch (error) {
    if (options.required) throw error
    return undefined
  }
}
