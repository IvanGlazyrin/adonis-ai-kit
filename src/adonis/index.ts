/**
 * AdonisJS 7 integration helpers: provider lifecycle additions, application-mode detection, and
 * additive IoC-container wrappers. Import from `adonis-ai-kit/adonis`.
 *
 * Nothing here mutates existing bindings destructively. The string `'ai'` key is overridden with
 * `container.bindValue('ai', ...)` and restored with `container.restore('ai')`; `container.swap`
 * is class-only and is never called on `'ai'`. Warmup apps (`app.getMode() === 'warmup'`) open no
 * DB/queue/transmit/redis connections, register no routes, and spawn nothing.
 */
export * from './mode.js'
export * from './container.js'
