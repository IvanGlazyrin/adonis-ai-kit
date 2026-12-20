import type { Logger } from '../logger.js'

/** A logger proxy that also builds named child loggers. */
export interface LazyLogger extends Logger {
  child(name: string): LazyLogger
}

interface LoggerContainer {
  container?: { make?: (key: string) => unknown }
}

interface ChildLogger extends Logger {
  child?(name: string): Logger
}

interface ResolvedLogger {
  logger: Logger
  prefix: string
}

function resolveLogger(app: unknown, name?: string): ResolvedLogger | undefined {
  let logger: ChildLogger | undefined
  try {
    logger = (app as LoggerContainer | undefined)?.container?.make?.('logger') as ChildLogger | undefined
  } catch {
    return undefined
  }
  if (!logger) return undefined
  if (name === undefined) return { logger, prefix: '' }
  if (logger.child) {
    try {
      const child = logger.child(name)
      if (child) return { logger: child, prefix: '' }
    } catch {
      // a malformed child() falls back to prefixing
    }
  }
  return { logger, prefix: `[${name}] ` }
}

/**
 * A logger for modules that load before AdonisJS binds `logger`: every call resolves
 * `app.container.make('logger')` again, and a missing or throwing container is a no-op.
 * `child(name)` uses `logger.child` when available and prefixes the message otherwise.
 */
export function lazyLogger(app: unknown, name?: string): LazyLogger {
  const call = (method: 'debug' | 'info' | 'warn' | 'error', message: string, args: unknown[]): void => {
    const resolved = resolveLogger(app, name)
    resolved?.logger[method]?.(resolved.prefix + message, ...args)
  }
  return {
    debug: (message, ...args) => call('debug', message, args),
    info: (message, ...args) => call('info', message, args),
    warn: (message, ...args) => call('warn', message, args),
    error: (message, ...args) => call('error', message, args),
    child: (childName) => lazyLogger(app, name ? `${name}.${childName}` : childName),
  }
}
