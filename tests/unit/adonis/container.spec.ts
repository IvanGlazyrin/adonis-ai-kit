import { test } from '@japa/runner'
import {
  aiContainer,
  bindAi,
  containerAlias,
  containerBindValue,
  containerConditionalBinding,
  containerCreateResolver,
  containerHasBinding,
  containerIf,
  containerMake,
  containerResolving,
  containerResolver,
  containerResolverBindValue,
  containerResolverHasBinding,
  containerWhen,
  resetAi,
  restoreAi,
  terminating,
} from '../../../src/adonis/index.js'

function mockApp() {
  const bindings = new Map<string, unknown>()
  const app = {
    container: {
      bindValue: (k: string, v: unknown) => bindings.set(k, v),
      restore: (k: string) => bindings.delete(k),
      restoreAll: () => bindings.clear(),
      alias: (from: string, to: string) => bindings.set(`alias:${from}`, to),
      resolving: (k: string, cb: unknown) => bindings.set(`resolving:${k}`, cb),
      hasBinding: (k: string) => bindings.has(k),
      make: async (k: string) => bindings.get(k),
      swap: (k: string, v: unknown) => bindings.set(`swap:${k}`, v),
    },
  } as any
  return { app, bindings }
}

test('bindValue on ai; restore ai; not container.swap(ai)', ({ assert }) => {
  const { app, bindings } = mockApp()
  ;(app as any).container.bindValue('ai', { fake: true })
  assert.deepEqual(bindings.get('ai'), { fake: true })
  ;(app as any).container.restore('ai')
  assert.isFalse(bindings.has('ai'))
})

test('bindAi uses container.bindValue(ai) not container.swap(ai)', async ({ assert }) => {
  const { app, bindings } = mockApp()
  let swapCalledOnAi = false
  app.container.swap = (k: unknown) => {
    if (k === 'ai' || (k as any)?.name === 'ai') swapCalledOnAi = true
  }
  await bindAi(app, { fake: true })
  assert.deepEqual(bindings.get('ai'), { fake: true })
  assert.isFalse(swapCalledOnAi)
})

test('restoreAi restores the original ai binding', async ({ assert }) => {
  const { app, bindings } = mockApp()
  await bindAi(app, { fake: true })
  assert.isTrue(containerHasBinding(app, 'ai'))
  await restoreAi(app)
  assert.isFalse(containerHasBinding(app, 'ai'))
  assert.isFalse(bindings.has('ai'))
})

test('nested bindAi/restoreAi restores each snapshot in order', async ({ assert }) => {
  const { app, bindings } = mockApp()
  bindings.set('ai', 'original')

  await bindAi(app, 'outer')
  await bindAi(app, 'inner')
  assert.equal(bindings.get('ai'), 'inner')

  await resetAi(app) // inner
  assert.equal(bindings.get('ai'), 'outer')

  await resetAi(app) // outer
  assert.equal(bindings.get('ai'), 'original')
})

test('resetAi restores ai and clears swaps/overrides', async ({ assert }) => {
  const { app, bindings } = mockApp()
  await bindAi(app, { fake: true })
  await resetAi(app)
  assert.isFalse(containerHasBinding(app, 'ai'))
  assert.equal(bindings.size, 0)
})

test('aiContainer returns the app container', ({ assert }) => {
  const { app } = mockApp()
  assert.strictEqual(aiContainer(app), app.container)
})

test('containerBindValue binds a value', ({ assert }) => {
  const { app, bindings } = mockApp()
  containerBindValue(app, 'key', 42)
  assert.equal(bindings.get('key'), 42)
})

test('containerAlias registers an alias', ({ assert }) => {
  const { app, bindings } = mockApp()
  containerAlias(app, 'aliasName', 'target')
  assert.equal(bindings.get('alias:aliasName'), 'target')
})

test('containerResolving registers a resolving hook', ({ assert }) => {
  const { app, bindings } = mockApp()
  const cb = () => {}
  containerResolving(app, 'lucid.db', cb)
  assert.strictEqual(bindings.get('resolving:lucid.db'), cb)
})

test('containerHasBinding reflects bindings', ({ assert }) => {
  const { app } = mockApp()
  assert.isFalse(containerHasBinding(app, 'nope'))
  containerBindValue(app, 'nope', 1)
  assert.isTrue(containerHasBinding(app, 'nope'))
})

test('containerMake resolves a binding key', async ({ assert }) => {
  const { app } = mockApp()
  containerBindValue(app, 'lucid.db', { db: true })
  const resolved = await containerMake(app, 'lucid.db')
  assert.deepEqual(resolved, { db: true })
})

test('containerMake supports optional Adonis services where present', async ({ assert }) => {
  const { app } = mockApp()
  for (const key of [
    'lucid.db',
    'emitter',
    'logger',
    'transmit',
    'auth.manager',
    'queue.manager',
    'redis',
    'app',
    'router',
    'migrator',
  ]) {
    containerBindValue(app, key, { key })
    assert.deepEqual(await containerMake(app, key), { key })
  }
})

test('containerMake falls back to containerResolver when make is absent', async ({ assert }) => {
  const app = {
    container: {
      containerResolver: () => ({ make: async (k: string) => `resolved:${k}` }),
    },
  } as any
  assert.equal(await containerMake(app, 'x'), 'resolved:x')
})

test('terminating registers an app.terminating hook', ({ assert }) => {
  const callbacks: unknown[] = []
  const app = { terminating: (cb: unknown) => callbacks.push(cb) } as any
  const cb = () => {}
  terminating(app, cb)
  assert.lengthOf(callbacks, 1)
  assert.strictEqual(callbacks[0], cb)
})

test('terminating is safe when app.terminating is unavailable', ({ assert }) => {
  terminating({} as any, () => {})
  assert.isTrue(true)
})

test('restoreAi restores original ai on a real @adonisjs/fold Container', async ({ assert }) => {
  const { Container } = await import('@adonisjs/fold')
  const container = new Container()
  const original = { original: true }
  container.singleton('ai', async () => original)
  const app = { container } as any

  const made = await container.make('ai')
  assert.strictEqual(made, original)

  await bindAi(app, { fake: true })
  assert.deepEqual(await container.make('ai'), { fake: true })

  await restoreAi(app)
  assert.strictEqual(await container.make('ai'), original)
})

test('restoreAi awaits an in-flight bindAi', async ({ assert }) => {
  const { Container } = await import('@adonisjs/fold')
  const container = new Container()
  const original = { original: true }
  container.singleton('ai', async () => original)
  const app = { container } as any

  await container.make('ai')

  void bindAi(app, { fake: true }) // not awaited
  await restoreAi(app) // awaits in-flight bindAi, then restores original
  assert.strictEqual(await container.make('ai'), original)
})

test('resetAi restores original ai on a real @adonisjs/fold Container', async ({ assert }) => {
  const { Container } = await import('@adonisjs/fold')
  const container = new Container()
  const original = { original: true }
  container.singleton('ai', async () => original)
  const app = { container } as any

  await container.make('ai')
  await bindAi(app, { fake: true })
  await resetAi(app)
  assert.strictEqual(await container.make('ai'), original)
})

test('containerIf registers conditional bindings on a real @adonisjs/fold Container', async ({ assert }) => {
  const { Container } = await import('@adonisjs/fold')
  const container = new Container()
  const app = { container } as any
  let enabled = true

  const builder = containerIf(app, () => enabled)
  assert.isDefined(builder)
  builder!.bind('plan', () => (enabled ? 'pro' : 'free'))

  assert.equal(await container.make('plan'), 'pro')
  enabled = false
  await assert.rejects(() => container.make('plan'))
})

test('containerConditionalBinding falls back to a regular binding', async ({ assert }) => {
  const { Container } = await import('@adonisjs/fold')
  const container = new Container()
  const app = { container } as any
  let enabled = false

  assert.isTrue(containerConditionalBinding(app, () => enabled, 'feature', () => 'conditional', true))
  container.bind('feature', () => 'fallback')

  assert.equal(await container.make('feature'), 'fallback')
  enabled = true
  assert.equal(await container.make('feature'), 'conditional')
  // The condition is evaluated on every resolution: a false condition falls through to the regular binding.
  enabled = false
  assert.equal(await container.make('feature'), 'fallback')
})

test('containerWhen returns the contextual builder (container.when(...).asksFor(...).provide(...))', async ({ assert }) => {
  const { Container } = await import('@adonisjs/fold')
  const container = new Container()
  const app = { container } as any
  class Parent {}
  class Dependency {}

  const builder = containerWhen(app, Parent)
  assert.isDefined(builder)
  const asked = builder!.asksFor(Dependency)
  assert.isFunction(asked.provide)
  asked.provide(() => ({ contextual: true }))
})

test('containerCreateResolver returns an isolated real ContainerResolver', async ({ assert }) => {
  const { Container, ContainerResolver } = await import('@adonisjs/fold')
  const container = new Container()
  container.bindValue('root', 'root-value')
  const app = { container } as any

  const resolver = containerCreateResolver(app)
  assert.instanceOf(resolver, ContainerResolver)
  assert.equal(await resolver!.make('root'), 'root-value')

  // A value bound on the resolver is isolated from the root container (per-request scoping).
  assert.isTrue(containerResolverBindValue(resolver, 'request', 'request-value'))
  assert.isTrue(containerResolverHasBinding(resolver, 'request'))
  assert.equal(await resolver!.make('request'), 'request-value')
  await assert.rejects(() => container.make('request'))

  // containerResolver() alias still prefers the containerResolver method when present.
  assert.isDefined(containerResolver(app))
})
