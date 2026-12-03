/**
 * AdonisJS config wrappers + `@adonisjs/core` `configProvider`.
 *
 * - `configGet(app, key, fallback)` reads `app.config.get(key, fallback)` (dot-notation).
 * - `configSet(app, key, value)` writes `app.config.set(key, value)`.
 * - `appConfigPath(app, file)` is `app.configPath(file)` (re-exported from `./app_state.js`).
 * - `defineAiConfigProvider(config)` returns an AdonisJS `configProvider` (`@adonisjs/core/config` `configProvider.create`)
 *   for `config/ai.ts`: a plain `AiConfig`, or an async `(app) => AiConfig | Promise<AiConfig>`; validated with
 *   `defineConfig`. No `app.env`, no `@adonisjs/core/services/env`.
 */
import { configProvider } from '@adonisjs/core'
import type { ApplicationService } from '@adonisjs/core/types'
import { defineConfig } from '../define_config.js'
import type { AiConfig } from '../types.js'
import { appConfigPath } from './app_state.js'

/** Minimal `@adonisjs/config` `Config` shape. */
export interface AppConfigLike {
  get<T = unknown>(key: string, defaultValue?: unknown): T
  set(key: string, value: unknown): void
  has?(key: string): boolean
}

function appConfig(app: unknown): AppConfigLike | undefined {
  return ((app as { config?: AppConfigLike } | undefined | null)?.config ?? undefined) as AppConfigLike | undefined
}

/** `app.config.get(key, fallback)`. */
export function configGet<T = unknown>(app: unknown, key: string, fallback?: T): T | undefined {
  const config = appConfig(app)
  if (!config || typeof config.get !== 'function') return fallback
  try {
    const value = config.get<T>(key, fallback)
    return value === undefined ? fallback : value
  } catch {
    return fallback
  }
}

/** `app.config.set(key, value)`. */
export function configSet(app: unknown, key: string, value: unknown): void {
  const config = appConfig(app)
  if (!config || typeof config.set !== 'function') return
  try {
    config.set(key, value)
  } catch {
    // ignore apps whose config is not ready
  }
}

/** `app.configPath(...segments)`. */
export function appConfigPathAt(app: unknown, ...segments: string[]): string {
  return appConfigPath(app, ...segments)
}

/** Input to `defineAiConfigProvider`: a ready `AiConfig`, or a resolver given the booted app. */
export type AiConfigProviderInput =
  | AiConfig
  | ((app: ApplicationService) => AiConfig | Promise<AiConfig>)

/**
 * `configProvider.create(async (app) => defineConfig(...))`. Use in `config/ai.ts`:
 * `export default defineAiConfigProvider({ ... })`. Resolves when the app is booted; no `app.env`.
 */
export function defineAiConfigProvider(input: AiConfigProviderInput) {
  return configProvider.create(async (app: ApplicationService): Promise<AiConfig> => {
    const resolved = typeof input === 'function' ? await input(app) : input
    return defineConfig(resolved)
  })
}
