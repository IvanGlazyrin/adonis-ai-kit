/**
 * AdonisJS application modes. `app.getMode()` reports one of these.
 *
 * - `run`: the app serves requests / runs as a long-lived process.
 * - `console`: booted for an Ace command (no HTTP server).
 * - `repl`: booted for the interactive REPL.
 * - `test`: booted for the test runner.
 * - `warmup`: booted only to inspect the app (no DB/queue/transmit/redis/routes/spawn; `ready`/`shutdown` not called).
 */
export type AppMode = 'run' | 'console' | 'repl' | 'test' | 'warmup'

/** Every recognized application mode. */
export const APP_MODES: readonly AppMode[] = ['run', 'console', 'repl', 'test', 'warmup']

/** Minimal shape we read off an AdonisJS application. */
interface ModeApp {
  getMode?: () => string
  mode?: string
  appMode?: string
  inProduction?: boolean
  nodeEnvironment?: string
}

/** Returns the current `app.getMode()`, normalized to an {@link AppMode}; defaults to `'run'`. */
export function appMode(app: unknown): AppMode {
  const anyApp = app as ModeApp | undefined | null
  let mode: string | undefined
  try {
    mode = typeof anyApp?.getMode === 'function' ? anyApp.getMode() : anyApp?.mode ?? anyApp?.appMode
  } catch {
    mode = undefined
  }
  if (typeof mode !== 'string' || mode.length === 0) return 'run'
  return (APP_MODES as readonly string[]).includes(mode) ? (mode as AppMode) : 'run'
}

/** True when the app is booted in `warmup` mode (no optional resources; `ready`/`shutdown` not called). */
export function isWarmup(app: unknown): boolean {
  return appMode(app) === 'warmup'
}

/** True when the app is booted in `test` mode. */
export function isTest(app: unknown): boolean {
  return appMode(app) === 'test'
}

/** True when the app is booted in `console` mode (Ace command; no HTTP server). */
export function isConsole(app: unknown): boolean {
  return appMode(app) === 'console'
}

/** True when the app runs in production (`app.inProduction` / `app.nodeEnvironment === 'production'`). */
export function isProduction(app: unknown): boolean {
  const anyApp = app as ModeApp | undefined | null
  if (anyApp?.inProduction === true) return true
  return anyApp?.nodeEnvironment === 'production'
}
