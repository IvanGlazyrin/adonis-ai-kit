/**
 * BYOK (bring your own key) contracts for per-user LLM providers.
 *
 * These are structural contracts for the `user_llm_providers` / `user_llm_models` tables; the kit does not ship
 * Lucid models. `@adonisjs/lucid` stays optional: this module imports nothing from it.
 *
 * Security: `api_key` is a secret. Mark the Lucid column `@column({ serializeAs: null })`, never log a provider row
 * directly, and use `providerSecret` / `serializeUserLlmProvider` (built on the kit `redactSecret` / `serializeAs`)
 * when a row must appear in output.
 */
import { redactSecret, serializeAs } from '../adonis/secrets.js'

/** Default table of per-user provider credentials. */
export const USER_LLM_PROVIDERS_TABLE = 'user_llm_providers'
/** Default table of per-user model selection. */
export const USER_LLM_MODELS_TABLE = 'user_llm_models'

/** Default BYOK tables (`user_llm_providers`, `user_llm_models`). */
export const BYOK_TABLES = {
  providers: USER_LLM_PROVIDERS_TABLE,
  models: USER_LLM_MODELS_TABLE,
} as const

/**
 * One row of `user_llm_providers` (`id`, `user_id`, `provider_catalog_id`, `api_key`, `is_enabled`, `is_default`,
 * `priority`, timestamps), normalized to camelCase. `apiKey` is never serialized in clear.
 */
export interface UserLlmProvider {
  id: string | number
  userId?: string | number
  /** models.dev provider id (for example `openai`, `anthropic`). */
  providerCatalogId: string
  /** The user's API key. Secret: never log it. */
  apiKey?: string | null
  /** `false` disables the credential. Default `true`. */
  isEnabled: boolean
  /** Preferred provider when several are enabled. */
  isDefault: boolean
  /** Lower numbers are tried first. Default `0`. */
  priority: number
  createdAt?: Date | string | null
  updatedAt?: Date | string | null
}

/**
 * One row of `user_llm_models` (`id`, `user_llm_provider_id`, `model_catalog_id`, `is_default`, `is_favorite`,
 * `favorite_order`, timestamps), normalized to camelCase.
 */
export interface UserLlmModel {
  id: string | number
  userLlmProviderId: string | number
  /** models.dev model id (for example `gpt-4o`). */
  modelCatalogId: string
  /** Preferred model of its provider. */
  isDefault: boolean
  /** Pinned by the user; favorites are ordered by `favoriteOrder`. */
  isFavorite: boolean
  favoriteOrder?: number | null
  createdAt?: Date | string | null
  updatedAt?: Date | string | null
}

/** Raw database row (snake_case columns, or a Lucid model serialized to camelCase). */
export type UserLlmRow = Record<string, unknown>

/** First defined value of a snake_case column or its camelCase alias. */
function pick<T>(row: UserLlmRow, snake: string, camel: string): T | null | undefined {
  const value = row[snake] ?? row[camel]
  return value === null ? null : (value as T | undefined)
}

/** Coerce an id-ish value to a string or number. */
function rowId(value: unknown): string | number | undefined {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') return value as string | number
  return undefined
}

/** Coerce DB booleans (MySQL/SQLite `0`/`1`, `'0'`/`'1'`, `'true'`/`'false'`) with an explicit fallback. */
function rowBool(value: unknown, fallback: boolean): boolean {
  if (value === true || value === 1 || value === '1' || value === 'true') return true
  if (value === false || value === 0 || value === '0' || value === 'false') return false
  return fallback
}

/** Coerce to a finite number, or `fallback`. Never `NaN`. */
function rowNumber(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(num) ? num : fallback
}

/** Coerce to a finite number or `null`. Never `NaN`. */
function rowOptionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const num = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(num) ? num : null
}

/** Normalize a `user_llm_providers` row (snake_case DB columns or camelCase object). */
export function userLlmProviderFromRow(row: UserLlmRow): UserLlmProvider {
  const id = rowId(row.id)
  if (id === undefined) throw new Error('user_llm_providers row is missing "id"')
  const providerCatalogId = pick<string>(row, 'provider_catalog_id', 'providerCatalogId')
  return {
    id,
    userId: rowId(pick(row, 'user_id', 'userId')),
    providerCatalogId: providerCatalogId === undefined || providerCatalogId === null ? '' : String(providerCatalogId),
    apiKey: pick<string>(row, 'api_key', 'apiKey') ?? null,
    isEnabled: rowBool(pick(row, 'is_enabled', 'isEnabled'), true),
    isDefault: rowBool(pick(row, 'is_default', 'isDefault'), false),
    priority: rowNumber(pick(row, 'priority', 'priority'), 0),
    createdAt: pick<Date | string>(row, 'created_at', 'createdAt') ?? null,
    updatedAt: pick<Date | string>(row, 'updated_at', 'updatedAt') ?? null,
  }
}

/** Normalize a `user_llm_models` row (snake_case DB columns or camelCase object). */
export function userLlmModelFromRow(row: UserLlmRow): UserLlmModel {
  const id = rowId(row.id)
  if (id === undefined) throw new Error('user_llm_models row is missing "id"')
  const providerId = rowId(pick(row, 'user_llm_provider_id', 'userLlmProviderId'))
  if (providerId === undefined) throw new Error('user_llm_models row is missing "user_llm_provider_id"')
  const modelCatalogId = pick<string>(row, 'model_catalog_id', 'modelCatalogId')
  return {
    id,
    userLlmProviderId: providerId,
    modelCatalogId: modelCatalogId === undefined || modelCatalogId === null ? '' : String(modelCatalogId),
    isDefault: rowBool(pick(row, 'is_default', 'isDefault'), false),
    isFavorite: rowBool(pick(row, 'is_favorite', 'isFavorite'), false),
    favoriteOrder: rowOptionalNumber(pick(row, 'favorite_order', 'favoriteOrder')),
    createdAt: pick<Date | string>(row, 'created_at', 'createdAt') ?? null,
    updatedAt: pick<Date | string>(row, 'updated_at', 'updatedAt') ?? null,
  }
}

/** The provider's API key, or `undefined` when unset/blank. Never log the returned value. */
export function providerApiKey(provider: Pick<UserLlmProvider, 'apiKey'> | null | undefined): string | undefined {
  const key = provider?.apiKey
  return typeof key === 'string' && key.trim() !== '' ? key : undefined
}

/**
 * Masked provider secret for logs/output: `''` when unset, otherwise `'[redacted]'` (kit `redactSecret`).
 * Never returns the key, even when `value` is a `@poppinss/utils` `Secret` or an `ApprovalSecret`.
 */
export function providerSecret(value?: unknown): string {
  return value === undefined || value === null || value === '' ? '' : redactSecret(value)
}

/**
 * JSON-safe provider row for logs/UI: the API key is masked by `serializeAs` (and explicitly by
 * `providerSecret`) and stays `undefined` when the provider has no key. Never leaks `api_key`.
 */
export function serializeUserLlmProvider(provider: UserLlmProvider): Record<string, unknown> {
  const serialized = serializeAs({
    id: provider.id,
    user_id: provider.userId,
    provider_catalog_id: provider.providerCatalogId,
    api_key: provider.apiKey,
    is_enabled: provider.isEnabled,
    is_default: provider.isDefault,
    priority: provider.priority,
    created_at: provider.createdAt,
    updated_at: provider.updatedAt,
  }) as Record<string, unknown>
  // Belt and braces: the `api_key` name is already redacted by `serializeAs`; a missing key stays undefined.
  serialized.api_key = providerApiKey(provider) === undefined ? undefined : providerSecret(provider.apiKey)
  return serialized
}
