import path from 'node:path'
import { fileURLToPath } from 'node:url'

interface HostApp {
  makePath(...segments: string[]): string
}

/** Minimal app shape for sync path helpers. No `app.env`. */
interface PathApp {
  appRoot?: string | URL
  makePath?: (...segments: string[]) => string
  configPath?: (...segments: string[]) => string
  hostPath?: (...segments: string[]) => string
}

/** The AdonisJS app service, or `null` outside an AdonisJS process. The only place `src/` asks the framework for paths. */
async function loadHostApp(): Promise<HostApp | null> {
  try {
    const { default: app } = await import('@adonisjs/core/services/app')
    return (app as HostApp | undefined) ?? null
  } catch {
    return null
  }
}

/**
 * A path under the application root: `app.makePath(...segments)` inside an AdonisJS process, otherwise (no AdonisJS,
 * or an app that is not booted yet) the same segments under the working directory.
 */
export async function hostPath(...segments: string[]): Promise<string> {
  const app = await loadHostApp()
  try {
    if (app) return app.makePath(...segments)
  } catch {
    // The app service exists but the app is not booted: use the working directory instead.
  }
  return path.resolve(process.cwd(), ...segments)
}

function appOf(app: unknown): PathApp {
  return (app ?? {}) as PathApp
}

/** `app.appRoot` as a filesystem path string. */
export function appRoot(app: unknown): string {
  const root = appOf(app).appRoot
  if (root instanceof URL) {
    try {
      return fileURLToPath(root)
    } catch {
      return root.toString()
    }
  }
  if (typeof root === 'string') return root
  return process.cwd()
}

/** A path under the app root. Prefers `app.makePath`, falls back to joining `app.appRoot`. */
export function appMakePath(app: unknown, ...segments: string[]): string {
  const anyApp = appOf(app)
  try {
    if (typeof anyApp.makePath === 'function') return anyApp.makePath(...segments)
  } catch {
    // app not booted; fall back
  }
  return path.resolve(appRoot(app), ...segments)
}

/** Alias of {@link appMakePath}. */
export function appPath(app: unknown, ...segments: string[]): string {
  return appMakePath(app, ...segments)
}

/** A path under `config/`. Prefers `app.configPath`, falls back to `appMakePath(app, 'config', ...)`. */
export function configPath(app: unknown, ...segments: string[]): string {
  const anyApp = appOf(app)
  try {
    if (typeof anyApp.configPath === 'function') return anyApp.configPath(...segments)
  } catch {
    // app not booted; fall back
  }
  return appMakePath(app, 'config', ...segments)
}

/** `app.configPath(...segments)`. */
export function appConfigPath(app: unknown, ...segments: string[]): string {
  return configPath(app, ...segments)
}

/** `app.hostPath` when present, else `app.makePath`. */
export function appHostPath(app: unknown, ...segments: string[]): string {
  const anyApp = appOf(app)
  try {
    if (typeof anyApp.hostPath === 'function') return anyApp.hostPath(...segments)
  } catch {
    // app not booted; fall back
  }
  return appMakePath(app, ...segments)
}
