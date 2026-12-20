/**
 * AdonisJS 7 integration helpers: provider lifecycle additions, application-mode detection, app-state wrappers,
 * additive IoC-container wrappers, `@adonisjs/env` env reading + `configProvider`, approval-secret helpers, and
 * `AiException` -> AdonisJS HTTP exception mapping with secret-safe rendering.
 * Import from `adonis-ai-kit/adonis`.
 *
 * Nothing here mutates existing bindings destructively. The string `'ai'` key is overridden with
 * `container.bindValue('ai', ...)` and restored with `container.restore('ai')`; `container.swap` is class-only
 * and is never called on `'ai'`. Warmup apps (`app.getMode() === 'warmup'`) open no DB/queue/transmit/redis
 * connections, register no routes, and spawn nothing. No `app.env`, no `app.metaFiles`, no `app.errorHandler`;
 * `app.rcFile.metaFiles` is the meta-files location. No `@adonisjs/core/services/env`. Secrets are never logged.
 */
export * from './mode.js'
export * from './container.js'
export * from './app_state.js'
export * from './hmr.js'
export * from './config.js'
export * from './secrets.js'
export * from './auth.js'
export * from './http_exception.js'
export * from './error_handler.js'
export * from './logger.js'
export {
  NO_ENABLED_MODELS_MESSAGE,
  SCOPED_AI_CONTAINER_KEY,
  ScopedAiMiddleware,
} from '../manager/scoped_middleware.js'
export type { ScopedAiContextLike, ScopedAiMiddlewareOptions } from '../manager/scoped_middleware.js'
