import { type ApplicationService } from '@adonisjs/core/types'
import type { AiConfig, AiTransmitConfig } from '../src/types.js'
import type { AiManager } from '../src/ai_manager.js'
import type { AiEvent } from '../src/events/types.js'
import type { AiObserver } from '../src/events/types.js'
import type { AiTransmitChannelFor, AiTransmitRouteHandlerModifier } from '../src/events/adonis_transmit.js'
import type { DbLlmConfigService, UserLlmDbLike } from '../src/lucid/user_model_resolver.js'
import { isWarmup, inTest, terminating, configGet, containerConditionalBinding } from '../src/adonis/index.js'

/**
 * Optional `@adonisjs/transmit` wiring for `AiProvider`. Disabled by default.
 * Extends `AiConfig.transmit` (`AiTransmitConfig`), narrowing `routeHandlerModifier` to AdonisJS `Route`.
 */
export interface AiTransmitProviderOptions extends AiTransmitConfig {
  /** Which channel an event goes to. `null` / `undefined` / `''` skips a given event. Default `'ai'`. */
  channelFor?: AiTransmitChannelFor
  /** Register `@adonisjs/transmit` `__transmit/*` routes in `boot()`. Default `false`; app-owned `start/routes`. */
  registerRoutes?: boolean
  /** Optional `Route` modifier passed to `transmit.registerRoutes(routeHandlerModifier)`. */
  routeHandlerModifier?: AiTransmitRouteHandlerModifier
}

/** `AiProvider` construction options. Constructor `transmit` overrides `app.config.get('ai.transmit')`. */
export interface AiProviderOptions {
  /** Forward `ai:*` events to `@adonisjs/transmit` (optional peer; lazy; no-op when missing; skipped in `warmup`). */
  transmit?: boolean | AiTransmitProviderOptions
}

/** The event of one `type`, as the AdonisJS emitter sends it under `ai:<type>`. */
type AiEventOf<T extends AiEvent['type']> = Extract<AiEvent, { type: T }>

declare module '@adonisjs/core/types' {
  export interface ContainerBindings {
    ai: AiManager
    /** Optional BYOK service, bound only when `lucid.db` is available (conditional binding). */
    'ai.userModels': DbLlmConfigService
  }

  export interface EventsList {
    'ai:call:started': AiEventOf<'call:started'>
    'ai:attempt:started': AiEventOf<'attempt:started'>
    'ai:step:finished': AiEventOf<'step:finished'>
    'ai:fallback': AiEventOf<'fallback'>
    /** Alias of `ai:fallback`, emitted alongside it. */
    'ai:fallback_invoked': AiEventOf<'fallback'> | AiEventOf<'fallback_invoked'>
    'ai:call:completed': AiEventOf<'call:completed'>
    'ai:call:failed': AiEventOf<'call:failed'>
    'ai:breaker:state': AiEventOf<'breaker:state'>
    // Agent pipeline
    'ai:agent:started': AiEventOf<'agent:started'>
    'ai:agent:finished': AiEventOf<'agent:finished'>
    'ai:agent:failed': AiEventOf<'agent:failed'>
    'ai:agent:phase': AiEventOf<'agent:phase'>
    'ai:agent:tool_call': AiEventOf<'agent:tool_call'>
    'ai:agent:tool_result': AiEventOf<'agent:tool_result'>
    'ai:approval:pending': AiEventOf<'approval:pending'>
    'ai:approval:decided': AiEventOf<'approval:decided'>
    'ai:approval:resumed': AiEventOf<'approval:resumed'>
    'ai:cost': AiEventOf<'cost'>
  }
}

/**
 * AdonisJS 7 Service Provider for the AI subsystem.
 * Registers 'ai' singleton in container, forwards its call events to the emitter as `ai:<type>`,
 * and installs HTTP response macros.
 *
 * Lifecycle (AdonisJS `ContainerProviderContract`):
 * - `register()`: binds the `ai` singleton. No other services are touched.
 * - `boot()`: installs the `response.streamAI` macro; when `transmit.registerRoutes === true` it also registers
 *   `@adonisjs/transmit` `__transmit/*` routes (explicit opt-in; apps normally own `start/routes`). Warmup skips.
 * - `start()`: called after all providers booted, before preloads. Registers `app.terminating`
 *   (once) so `shutdown()` runs on app termination. Registers no routes. In `warmup` mode it
 *   skips optional resource wiring entirely (no DB/queue/transmit/redis/spawn).
 * - `ready()`: called after the app is fully ready (preloads imported; HTTP server listening).
 *   No-op. Never called in `warmup` mode.
 * - `shutdown()`: stops ACP agent processes and settles pending confirmations; tolerates an
 *   unbuilt manager. Not called in `warmup` mode.
 */
export default class AiProvider {
  private manager?: AiManager
  private terminatingRegistered = false
  private shutdownCalled = false

  constructor(
    protected app: ApplicationService,
    protected options: AiProviderOptions = {}
  ) {}

  register() {
    this.app.container.singleton('ai', async () => {
      const { AiManager } = await import('../src/ai_manager.js')
      const { emitterObserver } = await import('../src/events/emitter_observer.js')
      const { adonisTransmitObserver, composeAiObservers } = await import('../src/events/adonis_transmit.js')
      // `app.config` (no `app.env`); supports `configProvider` (`defineAiConfigProvider`); `configGet` wrapper.
      const rawConfig = await resolveAiConfig(this.app)
      // Auto-wire a durable `LucidConversationStore` when `@adonisjs/lucid` is present and
      // `conversations.durable` / `conversations.store === 'lucid'`; `MemoryConversationStore` otherwise.
      // A warmup app opens no resources, so it keeps the raw config (never resolves `lucid.db`).
      let config = rawConfig
      if (!isWarmup(this.app)) {
        const { wireLucidConversations } = await import('../src/lucid/lucid_resolving.js')
        config = await wireLucidConversations(this.app, rawConfig)
      }
      const logger = await this.app.container.make('logger')
      const emitter = await this.app.container.make('emitter')

      // Root `ai:*` emitter events stay intact; `@adonisjs/transmit` is additive, lazy, optional, and no-op in warmup.
      const observers: AiObserver[] = [emitterObserver(emitter as unknown as { emit(name: string, payload: unknown): unknown })]
      const transmitOption = this.transmitOption()
      if (transmitOption && !isWarmup(this.app)) {
        const transmitSettings = typeof transmitOption === 'object' ? transmitOption : undefined
        observers.push(
          await adonisTransmitObserver(
            this.app as unknown as { container?: { make?(key: string): Promise<unknown> | unknown } },
            transmitSettings?.channelFor
          )
        )
      }

      this.manager = new AiManager(config, {
        logger,
        observer: composeAiObservers(observers),
      })
      return this.manager
    })
    this.registerUserModelsBinding()
  }

  /**
   * Optional BYOK service: `'ai.userModels'` is a conditional singleton that only resolves when `lucid.db` is
   * bound. `@adonisjs/lucid` stays optional; the database is resolved lazily on first use. No-op on containers
   * without conditional bindings (`@adonisjs/fold` < 11).
   */
  private registerUserModelsBinding(): void {
    containerConditionalBinding(
      this.app.container,
      (resolver) => {
        try {
          return typeof resolver.hasBinding === 'function' && resolver.hasBinding('lucid.db')
        } catch {
          return false
        }
      },
      'ai.userModels',
      async (resolver) => {
        const { DbLlmConfigService } = await import('../src/lucid/user_model_resolver.js')
        const db = await resolver.make('lucid.db')
        return new DbLlmConfigService({ db: db as unknown as UserLlmDbLike })
      },
      true
    )
  }

  async boot() {
    const { registerResponseMacro } = await import('../src/response_macro.js')
    registerResponseMacro()
    // Optional `@adonisjs/transmit`; **not** auto-registered unless `transmit.registerRoutes === true`.
    // Apps normally call `registerAiTransmitRoutes(app)` / `transmit.registerRoutes()` from app-owned `start/routes`.
    // Registering here (not in `start`) keeps `start()` route-free; warmup opens no resources.
    if (isWarmup(this.app)) return
    const transmitOption = this.transmitOption()
    if (typeof transmitOption === 'object' && transmitOption.registerRoutes === true) {
      const { registerAiTransmitRoutes } = await import('../src/events/adonis_transmit.js')
      await registerAiTransmitRoutes(
        this.app as unknown as { container?: { make?(key: string): Promise<unknown> | unknown }; getMode?: () => string },
        transmitOption.routeHandlerModifier
      )
    }
  }

  /**
   * Called after all providers have been booted, before preload files are imported.
   * No app-owned bindings are relied upon. Registers `app.terminating` once (not in `register`).
   * No routes are registered. Optional resource wiring is skipped in `warmup` mode.
   */
  async start() {
    const app = this.app as ApplicationService
    // Warmup apps inspect the app without opening resources; `shutdown`/`ready` are not called.
    if (isWarmup(app)) return
    // `app.terminating` is available on AdonisJS 7 apps; only mark registered once inside the branch.
    if (!this.terminatingRegistered && typeof app.terminating === 'function') {
      this.terminatingRegistered = true
      terminating(app, async () => {
        await this.shutdown()
      })
    }
    // AdonisJS testing: in test mode (`app.inTest`, `app.getMode()==='test'`, `app.getEnvironment()==='test'`),
    // register additive testing hooks. `@adonisjs/core/test_utils`, `@japa/plugin-adonisjs`, `@adonisjs/lucid`
    // (`container.resolving('testUtils', …)`, `unique`/`exists`, `app.usingVineJS`), `@adonisjs/queue` are optional
    // and lazy. `container.swap` is never called on `'ai'`. Use `resetAiForTest` / `withFakeAi` from `adonis-ai-kit/testing`.
    if (inTest(app)) {
      await this.registerTestingHooks(app)
    }

    // Optional `@adonisjs/queue` (`RegisterAiJobs` is itself a no-op when it is not installed); skip `warmup`.
    await this.registerAiJobs(app)
  }

  /** `AiProviderOptions.transmit`, falling back to `app.config.get('ai.transmit')`. */
  transmitOption(): AiProviderOptions['transmit'] {
    if (this.options.transmit !== undefined) return this.options.transmit
    const direct = configGet<AiProviderOptions['transmit']>(this.app, 'ai.transmit')
    if (direct !== undefined) return direct
    const ai = configGet<{ transmit?: AiProviderOptions['transmit'] }>(this.app, 'ai')
    return ai?.transmit
  }

  /** Register kit queue jobs with `@adonisjs/queue` `Locator` when available. Additive; no app queue provider. */
  async registerAiJobs(app: ApplicationService): Promise<void> {
    try {
      const { RegisterAiJobs } = await import('../src/queue/register.js')
      await RegisterAiJobs(app)
    } catch {
      // optional `@adonisjs/queue` unavailable; `RegisterAiJobs` itself is no-op when the package is missing
    }
  }

  /** Register additive, lazy, no-op-safe testing hooks in test mode. */
  async registerTestingHooks(app: ApplicationService): Promise<void> {
    try {
      const { registerAiTestingHooks } = await import('../src/testing/adonis.js')
      registerAiTestingHooks(app)
    } catch {
      // optional testing hooks unavailable; never break app boot in test mode
    }
  }

  /**
   * Called when the application is fully ready (preloads imported; HTTP server started).
   * Never called for an app booted in `warmup` mode. No-op.
   */
  async ready() {
    // Called after preloads; nothing to wire. Guarded against warmup by AdonisJS; still safe here.
    if (isWarmup(this.app)) return
  }

  /**
   * Stops ACP agent processes and settles pending confirmations on application shutdown.
   * Tolerates an unbuilt manager. Not called in `warmup` mode by AdonisJS.
   */
  async shutdown() {
    // Provider-level once guard: AdonisJS runs `app.terminating` hooks then provider `shutdown`,
    // so `shutdown()` can be reached twice; `AiManager.shutdown` idempotency is not enough for
    // user-provided `config.languageModels.shutdown`. Run cleanup once.
    if (this.shutdownCalled) return
    this.shutdownCalled = true
    await this.manager?.shutdown()
  }
}

/**
 * Read `app.config`'s `ai`, resolving an AdonisJS `configProvider` if one was used (`defineAiConfigProvider`).
 * A throwing `config/ai.ts` propagates: it is never replaced by an empty fallback config.
 */
export async function resolveAiConfig(app: ApplicationService): Promise<AiConfig> {
  const fallback: AiConfig = { default: 'openai', providers: {} }
  const raw = configGet<AiConfig>(app, 'ai', fallback) ?? fallback
  // `configProvider.create(...)` value (not auto-resolved): resolve it with `@adonisjs/core` `configProvider`.
  if (raw && typeof raw === 'object' && (raw as { type?: unknown }).type === 'provider' && typeof (raw as { resolver?: unknown }).resolver === 'function') {
    const { configProvider } = await import('@adonisjs/core')
    const resolved = await configProvider.resolve(app, raw)
    return (resolved as AiConfig | null) ?? fallback
  }
  return raw
}
