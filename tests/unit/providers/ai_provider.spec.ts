import { test } from '@japa/runner'
import AiProvider, { resolveAiConfig } from '../../../providers/ai_provider.js'

test('provider exposes AdonisJS lifecycle hooks', ({ assert }) => {
  const provider = new (AiProvider as any)({} as any)
  assert.isFunction(provider.register)
  assert.isFunction(provider.boot)
  assert.isFunction((provider as any).start)
  assert.isFunction((provider as any).ready)
  assert.isFunction(provider.shutdown)
})

test('start registers app.terminating once and never registers routes', async ({ assert }) => {  const terminatingCallbacks: unknown[] = []
  const routerCalls: unknown[] = []
  const app = {
    getMode: () => 'run',
    terminating: (cb: unknown) => terminatingCallbacks.push(cb),
    router: { get: (...args: unknown[]) => routerCalls.push(args), use: (...args: unknown[]) => routerCalls.push(args) },
    container: { make: async () => ({}) },
  } as any

  const provider = new AiProvider(app)
  await provider.start()
  await provider.start()

  assert.lengthOf(terminatingCallbacks, 1)
  assert.isFunction(terminatingCallbacks[0])
  assert.lengthOf(routerCalls, 0)

  // register() (not start()) owns the 'ai' binding; start() does not re-register bindings.
  const registered: string[] = []
  const app2 = {
    getMode: () => 'run',
    terminating: () => {},
    container: {
      singleton: (key: string) => registered.push(key),
      make: async () => ({}),
    },
  } as any
  await new AiProvider(app2).start()
  assert.notInclude(registered, 'ai')
})

test('start skips optional wiring and terminating registration in warmup', async ({ assert }) => {
  const terminatingCallbacks: unknown[] = []
  let madeConnections = 0
  const app = {
    getMode: () => 'warmup',
    terminating: (cb: unknown) => terminatingCallbacks.push(cb),
    container: {
      make: async () => {
        madeConnections++
        return {}
      },
    },
  } as any

  await new AiProvider(app).start()

  assert.lengthOf(terminatingCallbacks, 0)
  assert.equal(madeConnections, 0)
})

test('ready is a no-op and is not wired in warmup', async ({ assert }) => {
  const provider = new AiProvider({ getMode: () => 'warmup' } as any)
  await provider.ready() // must not throw in warmup
  assert.isFunction((provider as any).ready)
})

test('shutdown tolerates an unbuilt manager', async ({ assert }) => {
  const provider = new AiProvider({} as any)
  await provider.shutdown() // no register(), no manager -> must not throw
  assert.isTrue(true)
})

test('shutdown runs AiManager.shutdown at most once (app.terminating + provider shutdown)', async ({ assert }) => {
  const terminatingCallbacks: Array<() => Promise<void>> = []
  const app = {
    getMode: () => 'run',
    terminating: (cb: () => Promise<void>) => terminatingCallbacks.push(cb),
    container: { make: async () => ({}) },
  } as any

  let shutdowns = 0
  const provider = new AiProvider(app)
  ;(provider as any).manager = { shutdown: async () => { shutdowns++ } }

  await provider.start()
  assert.lengthOf(terminatingCallbacks, 1)

  await terminatingCallbacks[0]() // app.terminating hook
  await provider.shutdown() // AdonisJS provider shutdown afterwards
  await provider.shutdown() // extra calls are no-ops

  assert.equal(shutdowns, 1)
})

test('terminatingRegistered is only set when app.terminating is available', async ({ assert }) => {
  const callbacks: unknown[] = []
  const app: any = { getMode: () => 'run', container: { make: async () => ({}) } } // no app.terminating yet
  const provider = new AiProvider(app)

  await provider.start() // no app.terminating -> nothing registered
  assert.lengthOf(callbacks, 0)

  app.terminating = (cb: unknown) => callbacks.push(cb)
  await provider.start() // now available -> register once
  await provider.start() // ...and only once
  assert.lengthOf(callbacks, 1)
})

test('start ignores getMode errors and uses isWarmup only', async ({ assert }) => {
  const callbacks: unknown[] = []
  const app = {
    getMode: () => { throw new Error('no mode') },
    terminating: (cb: unknown) => callbacks.push(cb),
    container: { make: async () => ({}) },
  } as any
  const provider = new AiProvider(app)
  await provider.start() // must not throw; getMode error -> not warmup
  assert.lengthOf(callbacks, 1)
})

test('register preserves singleton ai, app.config, logger/emitter, emitterObserver', async ({ assert }) => {
  const bindings = new Map<string, unknown>()
  const madeKeys: string[] = []
  const app = {
    config: { get: (_key: string, fallback?: unknown) => fallback },
    container: {
      singleton: (key: string, factory: () => Promise<unknown>) => {
        bindings.set(key, factory)
      },
      make: async (key: string) => {
        madeKeys.push(key)
        return {}
      },
    },
  } as any

  new AiProvider(app).register()

  assert.isTrue(bindings.has('ai'))
  const manager = await (bindings.get('ai') as () => Promise<unknown>)()
  assert.isDefined(manager)
  assert.include(madeKeys, 'logger')
  assert.include(madeKeys, 'emitter')
})

test('start never registers transmit routes; boot owns the explicit opt-in and warmup skips', async ({ assert }) => {
  const made: string[] = []
  const app = {
    getMode: () => 'run',
    terminating: () => {},
    container: {
      make: async (key: string) => {
        made.push(key)
        return { registerRoutes: () => { made.push('routes') } }
      },
    },
  } as any

  const provider = new AiProvider(app, { transmit: { registerRoutes: true } })
  provider.registerAiJobs = async () => {}
  await provider.start()
  assert.notInclude(made, 'transmit')

  made.length = 0
  await provider.boot()
  assert.include(made, 'transmit')
  assert.include(made, 'routes')

  made.length = 0
  const warmupApp = { ...app, getMode: () => 'warmup' }
  await new AiProvider(warmupApp, { transmit: { registerRoutes: true } }).boot()
  assert.notInclude(made, 'transmit')
})

test('resolveAiConfig surfaces a configProvider failure instead of an empty fallback', async ({ assert }) => {
  const app = {
    config: {
      get: () => ({
        type: 'provider',
        resolver: async () => {
          throw new Error('boom from config/ai.ts')
        },
      }),
    },
  } as any

  await assert.rejects(() => resolveAiConfig(app), /boom from config\/ai\.ts/)
})

test('resolveAiConfig keeps a plain config object', async ({ assert }) => {
  const config = { default: 'openai', providers: { openai: { driver: 'openai' } } }
  const app = { config: { get: () => config } } as any
  assert.deepEqual(await resolveAiConfig(app), config)
})
