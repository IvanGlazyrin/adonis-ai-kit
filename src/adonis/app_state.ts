/**
 * AdonisJS 7 application-state wrappers. Pure reads; no `app.env`, no `app.metaFiles`, no `app.errorHandler`.
 *
 * - `app.getMode()` -> `appMode` (`run|console|repl|test|warmup`; see `./mode.js`, installed types say `run|warmup`,
 *   we stay tolerant). `isWarmup`/`isConsole`/`isRepl` are derived from it; `@adonisjs/core` `app.getMode()==='warmup'`
 *   apps open no resources.
 * - `app.getEnvironment()` -> `appEnvironment` (`web|console|test|repl|unknown`).
 * - `app.inProduction` / `app.inDev` / `app.inTest` -> `inProduction` / `inDev` / `inTest`; `app.nodeEnvironment` ->
 *   `nodeEnvironment`. `app.usingVineJS` -> `usingVineJS`. There is no `app.env` in AdonisJS 7.
 * - Paths (`src/host_paths.ts`): `app.appRoot`, `app.makePath`, `app.configPath`, `app.hostPath`. `hostPath` is async
 *   (`@adonisjs/core/services/app` + working-directory fallback); `appRoot`/`appPath`/`appMakePath`/`configPath`/
 *   `appConfigPath`/`appHostPath` are sync pure wrappers.
 * - `app.rcFile.metaFiles` is where meta files live; there is no `app.metaFiles`.
 */
import { appMode } from './mode.js'

export { appMode, isWarmup, isConsole, isTest, isProduction, APP_MODES, type AppMode } from './mode.js'
export {
  hostPath,
  appRoot,
  appPath,
  appMakePath,
  configPath,
  appConfigPath,
  appHostPath,
} from '../host_paths.js'

/** AdonisJS application environment (`app.getEnvironment()`). */
export type AppEnvironment = 'web' | 'console' | 'test' | 'repl' | 'unknown'

/** Minimal AdonisJS 7 app shape this module reads. None of `env`/`metaFiles`/`errorHandler` are used. */
export interface AppStateLike {
  getMode?: () => string
  mode?: string
  appMode?: string
  getEnvironment?: () => string
  environment?: string
  inProduction?: boolean
  inDev?: boolean
  inTest?: boolean
  nodeEnvironment?: string
  usingVineJS?: boolean
  appRoot?: string | URL
  makePath?: (...segments: string[]) => string
  configPath?: (...segments: string[]) => string
  hostPath?: (...segments: string[]) => string
  rcFile?: { metaFiles?: unknown[] }
}

function appOf(app: unknown): AppStateLike {
  return (app ?? {}) as AppStateLike
}

/** `app.getEnvironment()` (`web|console|test|repl|unknown`); defaults to `'unknown'`. */
export function appEnvironment(app: unknown): AppEnvironment {
  const anyApp = appOf(app)
  let value: string | undefined
  try {
    value = typeof anyApp.getEnvironment === 'function' ? anyApp.getEnvironment() : anyApp.environment
  } catch {
    value = undefined
  }
  if (value === 'web' || value === 'console' || value === 'test' || value === 'repl') return value
  // appMode 'test' implies test environment even if getEnvironment is absent
  if (appMode(app) === 'test') return 'test'
  if (appMode(app) === 'repl') return 'repl'
  if (appMode(app) === 'console') return 'console'
  return 'unknown'
}

/** `app.inProduction` (or `app.nodeEnvironment === 'production'`). */
export function inProduction(app: unknown): boolean {
  const anyApp = appOf(app)
  if (anyApp.inProduction === true) return true
  return nodeEnvironment(app) === 'production'
}

/** `app.inDev`. */
export function inDev(app: unknown): boolean {
  return appOf(app).inDev === true
}

/** `app.inTest` (or `appMode(app) === 'test'` / `appEnvironment(app) === 'test'`). */
export function inTest(app: unknown): boolean {
  const anyApp = appOf(app)
  if (anyApp.inTest === true) return true
  return appMode(app) === 'test' || appEnvironment(app) === 'test'
}

/** True when the app is booted in `repl` mode/environment. */
export function isRepl(app: unknown): boolean {
  return appMode(app) === 'repl' || appEnvironment(app) === 'repl'
}

/** `app.nodeEnvironment` (`development|production|test|...`); defaults to `'unknown'`. */
export function nodeEnvironment(app: unknown): string {
  const value = appOf(app).nodeEnvironment
  return typeof value === 'string' && value.length > 0 ? value : 'unknown'
}

/** `app.usingVineJS`: whether AdonisJS vinejs_provider is registered. */
export function usingVineJS(app: unknown): boolean {
  return appOf(app).usingVineJS === true
}

/** `app.rcFile.metaFiles` (never `app.metaFiles`). */
export function appMetaFiles(app: unknown): unknown[] {
  const metaFiles = appOf(app).rcFile?.metaFiles
  return Array.isArray(metaFiles) ? metaFiles : []
}
