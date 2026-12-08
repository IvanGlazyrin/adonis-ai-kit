import { test } from '@japa/runner'
import {
  NO_ENABLED_MODELS_MESSAGE,
  ScopedAiMiddleware,
  type ScopedAiContextLike,
} from '../../../src/adonis/index.js'
import { AiException } from '../../../src/errors.js'
import {
  forwardableConversation,
  mergeAiDefaults,
  ScopedAiManager,
  type RootAiManager,
} from '../../../src/manager/scoped_manager.js'
import type { AiDefaults, GenerateTextOptions, StreamTextOptions } from '../../../src/types.js'

function fakeRoot() {
  const calls: GenerateTextOptions[] = []
  const streamCalls: StreamTextOptions[] = []
  const root = {
    generateText: async (options: GenerateTextOptions) => {
      calls.push(options)
      return { text: 'ok' } as never
    },
    streamText: async (options: StreamTextOptions) => {
      streamCalls.push(options)
      return { textStream: [] } as never
    },
  } as unknown as RootAiManager
  return { root, calls, streamCalls }
}

async function realContext(auth?: unknown) {
  const { Container } = await import('@adonisjs/fold')
  const container = new Container()
  const { root, calls, streamCalls } = fakeRoot()
  container.bindValue('ai', root)
  const ctx: ScopedAiContextLike = { containerResolver: container.createResolver(), auth: auth as never }
  return { container, ctx, root, calls, streamCalls }
}

test.group('ScopedAiMiddleware', () => {
  test('binds a per-request ScopedAiManager on ctx.containerResolver; root ai is untouched', async ({ assert }) => {
    const { container, ctx, root } = await realContext({ user: { id: 7 } })
    await new ScopedAiMiddleware().handle(ctx, () => {})

    const scoped = await ctx.containerResolver!.make('ai')
    assert.instanceOf(scoped, ScopedAiManager)
    assert.notStrictEqual(scoped, root)
    // The per-request value is isolated: the root container still resolves the original manager.
    assert.strictEqual(await container.make('ai'), root)
  })

  test('owner defaults to user:<id> as a conversation default', async ({ assert }) => {
    const { ctx } = await realContext({ user: { id: 7 } })
    await new ScopedAiMiddleware().handle(ctx, () => {})
    const scoped = (await ctx.containerResolver!.make('ai')) as ScopedAiManager
    assert.deepEqual(scoped.getDefaults().conversation, { owner: 'user:7' })
  })

  test('owner can come from the organization (ownerOptions.preferOrg) or a custom resolver', async ({ assert }) => {
    const { ctx } = await realContext({ user: { id: 7, orgId: 3 } })
    await new ScopedAiMiddleware({ ownerOptions: { preferOrg: true } }).handle(ctx, () => {})
    let scoped = (await ctx.containerResolver!.make('ai')) as ScopedAiManager
    assert.deepEqual(scoped.getDefaults().conversation, { owner: 'org:3' })

    const seen: Array<{ user: unknown; ctx: unknown }> = []
    const { ctx: ctx2 } = await realContext({ user: { id: 9, orgId: 4 } })
    await new ScopedAiMiddleware({
      owner: (innerCtx, user) => {
        seen.push({ user, ctx: innerCtx })
        return `tenant:${(user as { orgId: number }).orgId}`
      },
    }).handle(ctx2, () => {})
    scoped = (await ctx2.containerResolver!.make('ai')) as ScopedAiManager
    assert.deepEqual(scoped.getDefaults().conversation, { owner: 'tenant:4' })
    assert.lengthOf(seen, 1)
  })

  test('is a no-op without ctx.auth: nothing is bound per request', async ({ assert }) => {
    const { ctx, root } = await realContext(undefined)
    await new ScopedAiMiddleware().handle(ctx, () => {})
    // The resolver still resolves the root binding (no per-request override was added).
    assert.strictEqual(await ctx.containerResolver!.make('ai'), root)
  })

  test('does not override explicit provider/model', async ({ assert }) => {
    const { ctx, calls } = await realContext({ user: { id: 1 } })
    await new ScopedAiMiddleware({ defaults: { provider: 'openai', model: 'gpt-default' } }).handle(ctx, () => {})
    const scoped = (await ctx.containerResolver!.make('ai')) as ScopedAiManager
    await scoped.generateText({ prompt: 'hi', provider: 'anthropic', model: 'claude-explicit' })
    assert.equal(calls[0].provider, 'anthropic')
    assert.equal(calls[0].model, 'claude-explicit')
  })

  test('does not override explicit models (provider/model defaults are dropped)', async ({ assert }) => {
    const { ctx, calls } = await realContext({ user: { id: 1 } })
    await new ScopedAiMiddleware({ defaults: { provider: 'openai', model: 'gpt-default' } }).handle(ctx, () => {})
    const scoped = (await ctx.containerResolver!.make('ai')) as ScopedAiManager
    await scoped.generateText({
      prompt: 'hi',
      models: [{ providerID: 'groq', modelID: 'llama' }],
    })
    assert.deepEqual(calls[0].models, [{ providerID: 'groq', modelID: 'llama' }])
    assert.isUndefined(calls[0].provider)
    assert.isUndefined(calls[0].model)
  })

  test('merges the owner into a call conversation and keeps the call id', async ({ assert }) => {
    const { ctx, calls } = await realContext({ user: { id: 5 } })
    await new ScopedAiMiddleware().handle(ctx, () => {})
    const scoped = (await ctx.containerResolver!.make('ai')) as ScopedAiManager
    // A real call carries the owner; the middleware default fills it in when the call only has the id.
    await scoped.generateText({ prompt: 'hi', conversation: { id: 'c1' } as never })
    assert.deepEqual(calls[0].conversation, { id: 'c1', owner: 'user:5' })
  })

  test('an explicit call owner wins over the scoped owner', async ({ assert }) => {
    const { ctx, calls } = await realContext({ user: { id: 5 } })
    await new ScopedAiMiddleware().handle(ctx, () => {})
    const scoped = (await ctx.containerResolver!.make('ai')) as ScopedAiManager
    await scoped.generateText({ prompt: 'hi', conversation: { id: 'c1', owner: 'user:99' } })
    assert.equal(calls[0].conversation?.owner, 'user:99')
  })

  test('defaults can be a function of the request/user and bind under a custom key', async ({ assert }) => {
    const { ctx } = await realContext({ user: { id: 2 } })
    await new ScopedAiMiddleware({
      key: 'aiScoped',
      defaults: (_innerCtx, user) => ({ metadata: { userId: (user as { id: number }).id } }),
    }).handle(ctx, () => {})
    const scoped = (await ctx.containerResolver!.make('aiScoped')) as ScopedAiManager
    assert.deepEqual(scoped.getDefaults().metadata, { userId: 2 })
  })

  test('BYOK resolveModels sets the scoped models default', async ({ assert }) => {
    const chain = [{ providerID: 'openai', modelID: 'gpt-4o', credentialKey: 'key:1' }]
    const { ctx, calls } = await realContext({ user: { id: 3 } })
    await new ScopedAiMiddleware({ resolveModels: () => chain }).handle(ctx, () => {})
    const scoped = (await ctx.containerResolver!.make('ai')) as ScopedAiManager
    assert.deepEqual(scoped.getDefaults().models, chain)
    await scoped.generateText({ prompt: 'hi' })
    assert.deepEqual(calls[0].models, chain)
  })

  test('BYOK [] is a configuration error; null keeps the fallback', async ({ assert }) => {
    const { ctx } = await realContext({ user: { id: 3 } })
    await assert.rejects(
      () => new ScopedAiMiddleware({ resolveModels: () => [] }).handle(ctx, () => {}),
      AiException,
      NO_ENABLED_MODELS_MESSAGE
    )

    const { ctx: ctx2 } = await realContext({ user: { id: 3 } })
    await new ScopedAiMiddleware({ resolveModels: () => null }).handle(ctx2, () => {})
    const scoped = (await ctx2.containerResolver!.make('ai')) as ScopedAiManager
    assert.isUndefined(scoped.getDefaults().models)
  })

  test('BYOK models take precedence over defaults.models (call models still win)', async ({ assert }) => {
    const appModels = [{ providerID: 'openai', modelID: 'app-default' }]
    const byok = [{ providerID: 'anthropic', modelID: 'user-model', credentialKey: 'key:1' }]
    const { ctx, calls } = await realContext({ user: { id: 3 } })
    await new ScopedAiMiddleware({ defaults: { models: appModels }, resolveModels: () => byok }).handle(ctx, () => {})
    const scoped = (await ctx.containerResolver!.make('ai')) as ScopedAiManager
    assert.deepEqual(scoped.getDefaults().models, byok)

    const callModels = [{ providerID: 'groq', modelID: 'llama' }]
    await scoped.generateText({ prompt: 'hi', models: callModels })
    assert.deepEqual(calls[0].models, callModels)
  })

  test('does not call resolveModels for a guest (ctx.auth set, no user)', async ({ assert }) => {
    let called = 0
    const { ctx } = await realContext({})
    await new ScopedAiMiddleware({
      resolveModels: () => {
        called++
        return null
      },
    }).handle(ctx, () => {})
    assert.equal(called, 0)
    const scoped = (await ctx.containerResolver!.make('ai')) as ScopedAiManager
    assert.isUndefined(scoped.getDefaults().models)
  })

  test('an owner-only conversation default is never forwarded as a conversation', async ({ assert }) => {
    const { ctx, calls, streamCalls } = await realContext({ user: { id: 1 } })
    await new ScopedAiMiddleware().handle(ctx, () => {})
    const scoped = (await ctx.containerResolver!.make('ai')) as ScopedAiManager

    await scoped.generateText({ prompt: 'hi' })
    await scoped.streamText({ prompt: 'hi' })
    assert.isUndefined(calls[0].conversation)
    assert.isUndefined(streamCalls[0].conversation)
    // The owner stays available for a call that supplies the conversation id.
    assert.deepEqual(scoped.getDefaults().conversation, { owner: 'user:1' })
    await scoped.generateText({ prompt: 'hi', conversation: { id: 'c1' } as never })
    assert.deepEqual(calls[1].conversation, { id: 'c1', owner: 'user:1' })
  })

  test('nested/repeated middleware keeps the already scoped binding', async ({ assert }) => {
    const { ctx } = await realContext({ user: { id: 1 } })
    const middleware = new ScopedAiMiddleware()
    await middleware.handle(ctx, () => {})
    const first = await ctx.containerResolver!.make('ai')
    await middleware.handle(ctx, () => {})
    assert.strictEqual(await ctx.containerResolver!.make('ai'), first)
  })
})

test.group('mergeAiDefaults conversation', () => {
  test('keeps a scoped owner when the override only supplies an id', ({ assert }) => {
    const merged = mergeAiDefaults({ conversation: { owner: 'user:1' } }, { conversation: { id: 'c1' } })
    assert.deepEqual(merged.conversation, { id: 'c1', owner: 'user:1' })
  })

  test('an override owner wins and other fields are kept', ({ assert }) => {
    const first = () => []
    const merged = mergeAiDefaults(
      { conversation: { id: 'c0', owner: 'user:1', prepareHistory: first } },
      { conversation: { id: 'c1', owner: 'user:2' } }
    )
    assert.deepEqual(merged.conversation, { id: 'c1', owner: 'user:2', prepareHistory: first })
  })

  test('models override drops provider/model defaults (precedence preserved)', ({ assert }) => {
    const merged: AiDefaults = mergeAiDefaults(
      { provider: 'openai', model: 'gpt', conversation: { owner: 'user:1' } } as AiDefaults,
      { models: [{ providerID: 'groq', modelID: 'llama' }] }
    )
    assert.isUndefined(merged.provider)
    assert.isUndefined(merged.model)
    assert.deepEqual(merged.models, [{ providerID: 'groq', modelID: 'llama' }])
  })

  test('forwardableConversation drops owner-only defaults and validates id/owner', ({ assert }) => {
    assert.isUndefined(forwardableConversation({ owner: 'user:1' }))
    assert.isUndefined(forwardableConversation(undefined))
    assert.deepEqual(forwardableConversation({ id: 'c1', owner: 'user:1' }), { id: 'c1', owner: 'user:1' })
    assert.throws(
      () => forwardableConversation({ id: 'c1' }),
      AiException,
      'conversation.owner is required when conversation.id is set'
    )
    assert.throws(() => forwardableConversation({ id: 'c1', owner: '  ' }), AiException)
  })
})
