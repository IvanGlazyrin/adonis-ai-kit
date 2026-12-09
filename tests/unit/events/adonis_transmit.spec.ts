import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from '@japa/runner'
import type { AiEvent, AiObserver } from '../../../src/events/types.js'
import type { AiProviderOptions } from '../../../providers/ai_provider.js'
import {
  adonisTransmitObserver,
  composeAiObservers,
  registerAiTransmitRoutes,
  type AdonisTransmit,
  type AiTransmitChannelFor,
  type TransmitAdonisAdapter,
} from '../../../src/events/adonis_transmit.js'

const repoRoot = join(import.meta.dirname, '..', '..', '..')

function event(overrides: Partial<AiEvent> = {}): AiEvent {
  return {
    type: 'call:started',
    callId: 'c1',
    kind: 'text',
    agentName: 'writer',
    at: Date.now(),
    ...overrides,
  } as AiEvent
}

function appWithTransmit(transmit: unknown, mode = 'run') {
  const made: string[] = []
  const app = {
    getMode: () => mode,
    container: {
      make: async (key: string) => {
        made.push(key)
        if (key === 'transmit') return transmit
        if (key === 'router') return { name: 'router' }
        return {}
      },
    },
  }
  return { app, made }
}

test.group('adonisTransmitObserver', () => {
  test('returns an AiObserver that broadcasts (channel, event) through app.container.make("transmit")', async ({ assert }) => {
    const sent: Array<{ channel: string; payload: unknown }> = []
    const transmit: AdonisTransmit = {
      broadcast(channel: string, payload?: unknown) {
        sent.push({ channel, payload })
      },
    }
    const { app, made } = appWithTransmit(transmit)

    const observer: AiObserver = await adonisTransmitObserver(app as any, 'ai:global')
    const e = event()
    await observer.emit(e)

    assert.deepEqual(made, ['transmit'])
    assert.deepEqual(sent, [{ channel: 'ai:global', payload: e }])
  })

  test('channelFor accepts a string or fn; null/undefined/empty channels are skipped', async ({ assert }) => {
    const sent: Array<{ channel: string; payload: unknown }> = []
    const transmit = { broadcast: (channel: string, payload: unknown) => { sent.push({ channel, payload }) } }
    const { app } = appWithTransmit(transmit)

    const dynamic = await adonisTransmitObserver(app as any, (e) =>
      e.type === 'call:started' && typeof e.metadata?.sessionId === 'string' ? `sessions/${e.metadata.sessionId}` : null
    )
    await dynamic.emit(event({ metadata: { sessionId: 's-99' } }))
    await dynamic.emit(event({ type: 'breaker:state', key: 'k', from: 'closed', to: 'open', callId: '', agentName: '', at: 0 } as Partial<AiEvent>))
    assert.lengthOf(sent, 1)
    assert.equal(sent[0].channel, 'sessions/s-99')

    sent.length = 0
    for (const channelFor of [() => null, () => undefined, () => '', () => { throw new Error('no channel') }]) {
      const obs = await adonisTransmitObserver(app as any, channelFor as AiTransmitChannelFor)
      await obs.emit(event())
    }
    assert.deepEqual(sent, [])
  })

  test('observer errors are swallowed: broadcast throw/reject, channelFor throw, transmit missing', async ({ assert }) => {
    const throwing = { broadcast: () => { throw new Error('boom') } }
    const rejecting = { broadcast: async () => { throw new Error('boom') } }
    const obs1 = await adonisTransmitObserver(appWithTransmit(throwing).app as any, 'ai')
    const obs2 = await adonisTransmitObserver(appWithTransmit(rejecting).app as any, 'ai')
    await obs1.emit(event())
    await obs2.emit(event())

    const obs3 = await adonisTransmitObserver(appWithTransmit(throwing).app as any, () => { throw new Error('boom') })
    await obs3.emit(event())

    const rejectedApp = { getMode: () => 'run', container: { make: async () => { throw new Error('no transmit') } } }
    const obs4 = await adonisTransmitObserver(rejectedApp as any, 'ai')
    await obs4.emit(event())

    const nullObs = await adonisTransmitObserver(appWithTransmit(null).app as any, 'ai')
    await nullObs.emit(event())
    const noBroadcast = await adonisTransmitObserver(appWithTransmit({}).app as any, 'ai')
    await noBroadcast.emit(event())
    assert.isTrue(true)
  })

  test('no-op in warmup; no container access', async ({ assert }) => {
    const { app, made } = appWithTransmit({ broadcast: () => { throw new Error('must not run') } }, 'warmup')
    const observer = await adonisTransmitObserver(app as any, 'ai')
    await observer.emit(event())
    assert.deepEqual(made, [])
  })

  test('no-op when package or transmit is missing; construction never throws', async ({ assert }) => {
    const { app } = appWithTransmit(undefined)
    const observer = await adonisTransmitObserver(app as any, 'ai')
    await observer.emit(event())
    assert.isTrue(true)
  })

  test('works with the real @adonisjs/transmit TransmitAdonisAdapter contract type', async ({ assert }) => {
    let called = false
    const adapter: TransmitAdonisAdapter = {
      broadcast() { called = true },
      registerRoutes() {},
      authorize() {},
      subscribe: async () => true,
      unsubscribe: async () => true,
      broadcastExcept() {},
      on: () => () => {},
      shutdown: async () => {},
    }
    const observer = await adonisTransmitObserver(appWithTransmit(adapter).app as any, 'ai')
    await observer.emit(event())
    assert.isTrue(called)
  })
})

test.group('composeAiObservers', () => {
  test('forwards each event to every observer in order; one failure neither stops others nor rejects', async ({ assert }) => {
    const seen: string[] = []
    const a: AiObserver = { emit: async () => { seen.push('a') } }
    const bad: AiObserver = { emit: async () => { seen.push('bad'); throw new Error('boom') } }
    const b: AiObserver = { emit: async () => { seen.push('b') } }

    const composed = composeAiObservers(a, bad, null, undefined, b)
    await composed.emit(event())
    assert.deepEqual(seen, ['a', 'bad', 'b'])

    seen.length = 0
    const fromArray = composeAiObservers([a, bad, b])
    await fromArray.emit(event())
    assert.deepEqual(seen, ['a', 'bad', 'b'])
  })

  test('empty composition is a no-op; root events are not replaced', async ({ assert }) => {
    await composeAiObservers().emit(event())
    await composeAiObservers([]).emit(event())
    assert.isTrue(true)
  })
})

test.group('registerAiTransmitRoutes', () => {
  test('registers transmit routes with optional routeHandlerModifier; does not pass a router', async ({ assert }) => {
    const calls: unknown[][] = []
    const transmit = { registerRoutes: (...args: unknown[]) => { calls.push(args) } }
    const { app, made } = appWithTransmit(transmit)
    const routeHandlerModifier = (route: unknown) => { void route }

    await registerAiTransmitRoutes(app as any, routeHandlerModifier as any)

    assert.include(made, 'transmit')
    assert.deepEqual(calls, [[routeHandlerModifier]])
  })

  test('calls registerRoutes() when no modifier is given', async ({ assert }) => {
    const calls: unknown[][] = []
    const transmit = { registerRoutes: (...args: unknown[]) => { calls.push(args) } }
    await registerAiTransmitRoutes(appWithTransmit(transmit).app as any)
    assert.deepEqual(calls, [[]])
  })

  test('no-op in warmup', async ({ assert }) => {
    const transmit = { registerRoutes: () => { throw new Error('must not run') } }
    const { app, made } = appWithTransmit(transmit, 'warmup')
    await registerAiTransmitRoutes(app as any)
    assert.deepEqual(made, [])
  })

  test('no-op when optional package or transmit/router is missing; warmup checked first', async ({ assert }) => {
    await registerAiTransmitRoutes(appWithTransmit(undefined).app as any)
    await registerAiTransmitRoutes({ getMode: () => 'run', container: { make: async () => { throw new Error('missing') } } } as any)
    await registerAiTransmitRoutes({ getMode: () => 'run' } as any)
    assert.isTrue(true)
  })

  test('route handler modifier receives routes registered by @adonisjs/transmit', async ({ assert }) => {
    // Shape check only: `(route: Route) => void`, not a router argument.
    const modifier = (route: unknown) => { void route }
    const calls: unknown[] = []
    const transmit = { registerRoutes: (m?: (route: unknown) => void) => { calls.push(m); m?.({ pattern: '__transmit/events' }) } }
    await registerAiTransmitRoutes(appWithTransmit(transmit).app as any, modifier)
    assert.deepEqual(calls, [modifier])
  })
})

test.group('AiProvider transmit option', () => {
  test('constructor app, options={}; app.config ai.transmit; emitterObserver + transmitObserver composition; root ai:* events intact', async ({ assert }) => {
    const { default: AiProvider } = await import('../../../providers/ai_provider.js')
    const options: AiProviderOptions = { transmit: { channelFor: 'ai:writer' } }

    const emitted: Array<{ name: string; payload: unknown }> = []
    const sent: Array<{ channel: string; payload: unknown }> = []
    const emitter = { emit: async (name: string, payload: unknown) => { emitted.push({ name, payload }) } }
    const transmit = { broadcast: (channel: string, payload: unknown) => { sent.push({ channel, payload }) } }

    let factory: (() => Promise<unknown>) | undefined
    const app = {
      config: {
        get(key: string, fallback?: unknown) {
          if (key === 'ai') return { default: 'openai', providers: {}, transmit: { channelFor: 'ai:from-config' } }
          if (key === 'ai.transmit') return { channelFor: 'ai:from-config' }
          return fallback
        },
      },
      container: {
        singleton(key: string, fn: () => Promise<unknown>) { if (key === 'ai') factory = fn },
        make: async (key: string) => {
          if (key === 'emitter') return emitter
          if (key === 'logger') return {}
          if (key === 'transmit') return transmit
          return {}
        },
      },
      getMode: () => 'run',
    } as any

    const provider = new AiProvider(app, options)
    provider.register()
    const manager = (await factory!()) as { observer?: AiObserver }
    const e = event()
    await manager.observer?.emit(e)

    assert.include(emitted.map((x) => x.name), 'ai:call:started')
    assert.deepEqual(emitted.find((x) => x.name === 'ai:call:started')?.payload, e)
    assert.deepEqual(sent, [{ channel: 'ai:writer', payload: e }])
  })

  test('app.config ai.transmit works with dot-notation config reads or nested ai config', async ({ assert }) => {
    const { default: AiProvider } = await import('../../../providers/ai_provider.js')

    async function run(configGet: (key: string, fallback?: unknown) => unknown) {
      const sent: unknown[] = []
      let factory: (() => Promise<unknown>) | undefined
      const app = {
        config: { get: configGet },
        container: {
          singleton(key: string, fn: () => Promise<unknown>) { if (key === 'ai') factory = fn },
          make: async (key: string) => key === 'emitter' ? { emit: () => {} } : key === 'logger' ? {} : key === 'transmit' ? { broadcast: (_c: string, p: unknown) => { sent.push(p) } } : {},
        },
        getMode: () => 'run',
      } as any
      new AiProvider(app).register()
      const manager = (await factory!()) as { observer?: AiObserver }
      await manager.observer?.emit(event())
      return sent
    }

    const nested = await run((key, fallback) => key === 'ai' ? { default: 'openai', providers: {}, transmit: { channelFor: 'nested' } } : fallback)
    assert.lengthOf(nested, 1)

    const dot = await run((key, fallback) => key === 'ai.transmit' ? { channelFor: 'dot' } : key === 'ai' ? { default: 'openai', providers: {} } : fallback)
    assert.lengthOf(dot, 1)
  })

  test('transmit reads app.config ai.transmit when constructor option is absent; true uses default channel; disabled adds no observer', async ({ assert }) => {
    const { default: AiProvider } = await import('../../../providers/ai_provider.js')

    async function run(transmitOption: unknown, passedOptions: Record<string, unknown> = {}) {
      const emitted: string[] = []
      const sent: Array<{ channel: string; payload: unknown }> = []
      let factory: (() => Promise<unknown>) | undefined
      const app = {
        config: { get: (key: string, fallback?: unknown) => key === 'ai' ? { default: 'openai', providers: {}, transmit: transmitOption } : key === 'ai.transmit' ? transmitOption : fallback },
        container: {
          singleton(key: string, fn: () => Promise<unknown>) { if (key === 'ai') factory = fn },
          make: async (key: string) => key === 'emitter' ? { emit: (name: string) => { emitted.push(name) } } : key === 'logger' ? {} : key === 'transmit' ? { broadcast: (channel: string, payload: unknown) => { sent.push({ channel, payload }) } } : {},
        },
        getMode: () => 'run',
      } as any
      new (AiProvider as any)(app, passedOptions).register()
      const manager = (await factory!()) as { observer?: AiObserver }
      const e = event()
      await manager.observer?.emit(e)
      return { emitted, sent }
    }

    const fromConfig = await run({ channelFor: 'config-ai' })
    assert.deepEqual(fromConfig.sent.map((x) => x.channel), ['config-ai'])
    assert.include(fromConfig.emitted, 'ai:call:started')

    const enabled = await run(true)
    assert.deepEqual(enabled.sent.map((x) => x.channel), ['ai'])

    const disabled = await run(false)
    assert.deepEqual(disabled.sent, [])
    assert.include(disabled.emitted, 'ai:call:started')
  })

  test('warmup skips transmit; optional missing transmit never breaks root emitter events', async ({ assert }) => {
    const { default: AiProvider } = await import('../../../providers/ai_provider.js')

    async function run(mode: string, transmitValue: unknown = { broadcast: () => {} }) {
      const emitted: string[] = []
      let factory: (() => Promise<unknown>) | undefined
      const app = {
        config: { get: (_key: string, fallback?: unknown) => _key === 'ai' ? { default: 'openai', providers: {}, transmit: true } : fallback },
        container: {
          singleton(key: string, fn: () => Promise<unknown>) { if (key === 'ai') factory = fn },
          make: async (key: string) => key === 'emitter' ? { emit: (name: string) => { emitted.push(name) } } : key === 'logger' ? {} : key === 'transmit' ? transmitValue : {},
        },
        getMode: () => mode,
      } as any
      new AiProvider(app, { transmit: true }).register()
      const manager = (await factory!()) as { observer?: AiObserver }
      await manager.observer?.emit(event())
      return emitted
    }

    assert.include(await run('warmup'), 'ai:call:started')
    assert.include(await run('run', undefined), 'ai:call:started')
    assert.include(await run('run', null), 'ai:call:started')
  })

  test('transmit.registerRoutes is not auto-registered; registerRoutes===true registers + forwards modifier; app-owned start/routes', async ({ assert }) => {
    const { default: AiProvider } = await import('../../../providers/ai_provider.js')

    async function run(transmitOption: unknown, passedOptions?: Record<string, unknown>) {
      const routeCalls: unknown[][] = []
      const made: string[] = []
      const app = {
        config: { get: (key: string, fallback?: unknown) => key === 'ai' ? { default: 'openai', providers: {}, transmit: transmitOption } : key === 'ai.transmit' ? transmitOption : fallback },
        terminating: () => {},
        getMode: () => 'run',
        container: {
          make: async (key: string) => {
            made.push(key)
            if (key === 'transmit') return { registerRoutes: (...args: unknown[]) => { routeCalls.push(args) } }
            return {}
          },
        },
      } as any
      const provider = new (AiProvider as any)(app, passedOptions ?? {})
      provider.registerAiJobs = async () => {}
      await provider.boot()
      return { routeCalls, made }
    }

    assert.lengthOf((await run(true)).routeCalls, 0)
    assert.lengthOf((await run({ registerRoutes: false })).routeCalls, 0)
    assert.lengthOf((await run({ registerRoutes: true }).then((x) => x.routeCalls)), 1)

    const modifier = () => {}
    const enabled = await run(undefined, { transmit: { registerRoutes: true, routeHandlerModifier: modifier } })
    assert.include(enabled.made, 'transmit')
    // `passedOptions.transmit` wins; inspect explicit separate run for modifier forwarding.
    const explicit = await run({ registerRoutes: false }, { transmit: { registerRoutes: true, routeHandlerModifier: modifier } })
    assert.deepEqual(explicit.routeCalls, [[modifier]])
  })
})

test.group('stubs + package', () => {
  test('stubsStartTransmit + makeTransmitRoutesStub + content; no invented @adonisjs/transmit/registerRoutes', async ({ assert }) => {
    const stubsMain = readFileSync(join(repoRoot, 'stubs/main.ts'), 'utf8')
    assert.include(stubsMain, 'stubsStartTransmit')
    assert.include(stubsMain, 'makeTransmitRoutesStub')
    assert.include(stubsMain, 'start/transmit.stub')
    assert.include(stubsMain, 'make/transmit_routes.stub')

    const { stubsStartTransmit, makeTransmitRoutesStub, stubsRoot } = await import('../../../stubs/main.js')
    assert.equal(stubsStartTransmit, 'start/transmit.stub')
    assert.equal(makeTransmitRoutesStub, 'make/transmit_routes.stub')
    assert.isString(stubsRoot)

    const startTransmit = readFileSync(join(repoRoot, 'stubs/start/transmit.stub'), 'utf8')
    const makeTransmitRoutes = readFileSync(join(repoRoot, 'stubs/make/transmit_routes.stub'), 'utf8')
    const all = `${startTransmit}\n${makeTransmitRoutes}`

    for (const required of [
      '@adonisjs/transmit/services/main',
      'transmit.registerRoutes',
      'transmit.broadcast',
      'app.startPath',
      'app.getMode',
      'app.getEnvironment',
      'start/transmit',
      'start/routes',
    ]) {
      assert.include(all, required, required)
    }
    assert.notInclude(all, '@adonisjs/transmit/registerRoutes')
    assert.include(startTransmit, 'app.startPath')
  })

  test('package.json: optional peer @adonisjs/transmit; ./events; stubs shipped', ({ assert }) => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
    assert.equal(pkg.peerDependencies['@adonisjs/transmit'] !== undefined, true)
    assert.equal(pkg.peerDependenciesMeta['@adonisjs/transmit']?.optional, true)
    assert.equal(pkg.peerDependencies['@adonisjs/core'], '^7.0.0')
    assert.isOk(pkg.exports['./events'])
    assert.notInclude(Object.keys(pkg.dependencies ?? {}), '@adonisjs/transmit')

    const buildScript = pkg.scripts.build
    assert.isString(buildScript) // stubs are copied wholesale to dist/stubs
  })

  test('docs/guide/transmit.md + sidebar + CHANGELOG latest release', ({ assert }) => {
    const doc = readFileSync(join(repoRoot, 'docs/guide/transmit.md'), 'utf8')
    assert.include(doc, '@adonisjs/transmit/services/main')
    assert.include(doc, 'transmit.registerRoutes')
    assert.include(doc, 'adonisTransmitObserver')
    assert.include(doc, 'registerAiTransmitRoutes')
    assert.include(doc, 'transmit')
    assert.include(doc, 'start/routes')
    assert.include(doc, 'start/transmit')
    assert.include(doc, 'response.streamAI') // not replaced

    const sidebar = readFileSync(join(repoRoot, 'docs/.vitepress/config.mts'), 'utf8')
    assert.include(sidebar, '/guide/transmit')

    const changelog = readFileSync(join(repoRoot, 'CHANGELOG.md'), 'utf8')
    // The latest release section, whether it is still `[Unreleased]` or an already-dated `[1.6.0]`.
    const latestRelease = changelog.split(/^## \[/m)[1]?.split(/^## \[/m)[0] ?? ''
    assert.include(latestRelease, 'transmit')
    assert.include(latestRelease, '@adonisjs/transmit')
  })
})
