/**
 * Secret helpers for AdonisJS config. `@adonisjs/env` provides `env` (`env.get(...)`); there is no `app.env`.
 *
 * - `readAppEnv(env, key, fallback)` reads a single variable off an `@adonisjs/env` `Env` (or any `{ get }`).
 * - `approvalsSecretFromEnv(env, 'AI_APPROVAL_SECRET', 'APP_KEY')` returns an `ApprovalSecret` (reuses
 *   `approvalSecret`); reads `AI_APPROVAL_SECRET`, falling back to `APP_KEY`; **never** accepts <32 bytes;
 *   **never** logs the value.
 * - `requireApprovalSecret(value)` validates >=32 bytes (`APPROVAL_SECRET_MIN_BYTES`) and returns `ApprovalSecret`.
 * - `redactSecret(value)` returns `'[redacted]'`. `serializeAs(...)` produces secret-safe JSON-safe output.
 *   `ApprovalSecret` redaction is reused; secret masking is not regressed.
 */
import type { ApprovalSecret } from '../approvals/secret.js'
import { requireApprovalSecret } from '../approvals/secret.js'

export {
  ApprovalSecret,
  approvalSecret,
  requireApprovalSecret,
  redactSecret,
  serializeAs,
  REDACTED,
  APPROVAL_SECRET_MIN_BYTES,
} from '../approvals/secret.js'

/** Marker for redacted secrets. */
export const REDACTED_SECRET = '[redacted]'

/** Minimal `@adonisjs/env` `Env` shape: `get(key, defaultValue?)`. */
export interface EnvGetLike {
  get(key: string, defaultValue?: unknown): unknown
}

/** Source of environment values. `@adonisjs/env` `Env`, `@adonisjs/core/env`, `process.env`, or a plain record. */
export type AppEnvSource = EnvGetLike | Record<string, unknown> | undefined | null

/** Pull a raw value out of an env source. */
function envRaw(env: AppEnvSource, key: string): unknown {
  if (env === undefined || env === null) return undefined
  if (typeof (env as EnvGetLike).get === 'function') return (env as EnvGetLike).get(key)
  if (typeof env === 'object' && key in (env as Record<string, unknown>)) return (env as Record<string, unknown>)[key]
  return undefined
}

/** Whether `value` is an env source with `.get`. */
function hasGet(value: unknown): boolean {
  return !!value && typeof value === 'object' && typeof (value as EnvGetLike).get === 'function'
}

/** Coerce an env value to a string when possible. `@poppinss/utils` `Secret` extractor: `release()`. */
function envString(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value && typeof value === 'object') {
    const obj = value as { release?: () => unknown; reveal?: () => unknown }
    const extractor = typeof obj.release === 'function' ? obj.release : typeof obj.reveal === 'function' ? obj.reveal : undefined
    if (extractor) {
      const revealed = extractor.call(value)
      return typeof revealed === 'string' ? revealed : undefined
    }
  }
  return undefined
}

/**
 * Read one env variable. `@adonisjs/env` `env.get(key, defaultValue)`; `@adonisjs/core/env`; `process.env`;
 * never `app.env`. `fallback` returned when unset/empty.
 */
export function readAppEnv(env: AppEnvSource, key: string, fallback?: string): string | undefined
export function readAppEnv(key: string, fallback?: string): string | undefined
export function readAppEnv(envOrKey: AppEnvSource | string, keyOrFallback?: string, fallback?: string): string | undefined {
  // `readAppEnv(key, fallback)` form: read `process.env`, no `app.env`
  if (typeof envOrKey === 'string' && fallback === undefined && !hasGet(envOrKey)) {
    const key = envOrKey
    const fb = keyOrFallback
    const raw = envRaw(process.env, key)
    const value = envString(raw)
    if (value !== undefined && value !== '') return value
    if (fb !== undefined) return fb
    return value === '' ? '' : undefined
  }
  const env = envOrKey as AppEnvSource
  const key = (keyOrFallback ?? '') as string
  const raw = envRaw(env, key)
  const value = envString(raw)
  if (value !== undefined && value !== '') return value
  if (typeof (env as EnvGetLike | undefined | null)?.get === 'function' && fallback !== undefined) {
    const withDefault = envString((env as EnvGetLike).get(key, fallback))
    if (withDefault !== undefined && withDefault !== '') return withDefault
  }
  if (fallback !== undefined) return fallback
  return value === '' ? '' : undefined
}

/**
 * Build an `ApprovalSecret` from env. Reads `key` (default `'AI_APPROVAL_SECRET'`); when that is unset/empty,
 * reads `fallbackKey` (default `'APP_KEY'`). Wraps with `approvalSecret`. **Never** accepts <32 bytes and
 * **never** logs the value. Throws when neither source yields >=32 bytes.
 */
export function approvalsSecretFromEnv(
  env: AppEnvSource,
  key = 'AI_APPROVAL_SECRET',
  fallbackKey = 'APP_KEY'
): ApprovalSecret {
  const primary = readAppEnv(env, key)
  const raw = primary !== undefined && primary !== '' ? primary : readAppEnv(env, fallbackKey)
  return requireApprovalSecret(raw)
}

/** `@adonisjs/env` `Env` instance type. No `app.env`; no `@adonisjs/core/services/env`. */
export type { Env as AdonisEnv } from '@adonisjs/env'

/**
 * Application environment. There is no `app.env` in AdonisJS 7. Returns `process.env`, or reads `key`.
 * `appEnv(app, key, fallback)`. Never reads `app.env`.
 */
export function appEnv(app: unknown, key?: string, fallback?: string): NodeJS.ProcessEnv | string | undefined {
  void app // AdonisJS 7 has no `app.env`; app is not consulted for `.env`
  const source: Record<string, string | undefined> = { ...process.env }
  if (key === undefined) return source as NodeJS.ProcessEnv
  const value = source[key]
  return value !== undefined && value !== '' ? value : fallback
}

/**
 * Load `@adonisjs/env` `Env` (`@adonisjs/env` `Env.create(appRoot, schema)`): reads `.env*` from `appRoot`,
 * merges `process.env`, validates with `schema`. `appRoot` URL or path. No `app.env`.
 */
export async function loadEnv(
  appRoot: string | URL,
  schema: Record<string, unknown> = {}
): Promise<import('@adonisjs/env').Env<Record<string, unknown>>> {
  const { Env } = await import('@adonisjs/env')
  const rootUrl = appRoot instanceof URL ? appRoot : normalizeRootUrl(appRoot)
  return Env.create(rootUrl, schema as never) as unknown as Promise<import('@adonisjs/env').Env<Record<string, unknown>>>
}

function normalizeRootUrl(p: string): URL {
  const withSlash = p.endsWith('/') || p.endsWith('\\') ? p : `${p}/`
  if (withSlash.startsWith('file:')) return new URL(withSlash)
  if (/^[a-zA-Z]:[\\/]/.test(withSlash) || withSlash.startsWith('\\')) {
    return new URL(`file:///${withSlash.replace(/\\/g, '/')}`)
  }
  if (withSlash.startsWith('/')) return new URL(`file://${withSlash}`)
  return new URL(`file://${process.cwd()}/${withSlash}`)
}
