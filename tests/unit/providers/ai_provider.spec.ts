import { test } from '@japa/runner'
import AiProvider from '../../../providers/ai_provider.js'

test('provider exposes AdonisJS lifecycle hooks', ({ assert }) => {
  const provider = new (AiProvider as any)({} as any)
  assert.isFunction(provider.register)
  assert.isFunction(provider.boot)
  assert.isFunction((provider as any).start)
  assert.isFunction((provider as any).ready)
  assert.isFunction(provider.shutdown)
})

test('start registers app.terminating once and never registers routes', async ({ assert }) => {
  const terminatingCallbacks: unknown[] = []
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
