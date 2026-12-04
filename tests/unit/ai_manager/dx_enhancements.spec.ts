import { test } from '@japa/runner'
import { tool } from 'ai'
import { MockLanguageModelV4, convertArrayToReadableStream } from 'ai/test'
import { z } from 'zod'
import { AiManager } from '../../../src/ai_manager.js'
import type { AgentPromptConfig } from '../../../src/agents/loader.js'
import { BudgetEnforcer } from '../../../src/budget/budget_enforcer.js'
import { ModelsDevSource } from '../../../src/catalog/source.js'
import { defineConfig } from '../../../src/define_config.js'
import type { AiEvent } from '../../../src/events/types.js'
import { LanguageModelFactory, ProviderFactoryRegistry, type ResolvedModel } from '../../../src/models/index.js'

const usage = (inp: number, out: number) => ({
  inputTokens: { total: inp, noCache: inp, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: out, text: out, reasoning: 0 },
})
const finish = (unified: 'stop' | 'tool-calls' = 'stop') => ({ unified, raw: unified })

const textModel = (id: string, text: string) =>
  new MockLanguageModelV4({
    provider: 'mock',
    modelId: id,
    doGenerate: async () => ({
      content: [{ type: 'text', text }],
      finishReason: finish(),
      usage: usage(10, 5),
      warnings: [],
    }),
    doStream: async () => ({
      stream: convertArrayToReadableStream([
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: '1' },
        { type: 'text-delta', id: '1', delta: text },
        { type: 'text-end', id: '1' },
        { type: 'finish', finishReason: finish(), usage: usage(10, 5) },
      ]),
    }),
  })

const resolved = (modelID: string, credentialKey: string): ResolvedModel => ({
  providerID: 'mock',
  modelID,
  npm: 'mock-pkg',
  credentialKey,
})

const createTestManager = (
  models: Record<string, MockLanguageModelV4>,
  extra: Record<string, unknown> = {}
) => {
  const factories = new ProviderFactoryRegistry()
  factories.register('mock-pkg', () => ({ languageModel: (id: string) => models[id] }) as never)
  return new AiManager(
    defineConfig({
      default: 'main',
      providers: { main: { driver: 'custom', factory: () => textModel('main', 'from main'), defaultModel: 'main' } },
      catalog: { autoPricing: false },
      languageModels: new LanguageModelFactory({ factories }),
      ...extra,
    } as never),
    { info() {}, warn() {}, error() {}, debug() {} }
  )
}

test.group('AiManager.withDefaults & scoped clients', () => {
  test('withDefaults binds models, metadata, budget, conversation and composes events', async ({ assert }) => {
    const m = createTestManager({ a: textModel('a', 'from scoped chain') })
    const conv = await m.conversations.start('u1')
    const budget = new BudgetEnforcer({ perSessionMaxTokens: 1000 })
    const outerEvents: string[] = []
    const callEvents: string[] = []

    const scoped = m.withDefaults({
      models: [resolved('a', 'k:1')],
      agentName: 'scoped-agent',
      metadata: { tenant: 'acme', step: 'base' },
      conversation: { id: conv.id, owner: 'u1' },
      budget: { enforcer: budget },
      onEvent: (e: AiEvent) => {
        if (e.type === 'call:completed') outerEvents.push(e.model)
      },
    })

    const res = await scoped.generateText({
      prompt: 'hi',
      metadata: { step: 'override' },
      onEvent: (e) => {
        if (e.type === 'call:completed') callEvents.push(e.model)
      },
    })

    assert.equal(res.text, 'from scoped chain')
    assert.equal(res.model, 'a')
    assert.deepEqual(outerEvents, ['a'])
    assert.deepEqual(callEvents, ['a'])
    assert.isDefined(res.conversation)
    assert.equal(budget.getSummary().sessionTokensUsed, 15)
    assert.strictEqual(scoped.getCircuitBreaker(), m.getCircuitBreaker())
    assert.strictEqual(scoped.getCostTracker(), m.getCostTracker())

    const lastCost = m.getCostTracker().getRecords().at(-1)
    assert.equal(lastCost?.agentName, 'scoped-agent')
    assert.equal(lastCost?.metadata?.tenant, 'acme')
    assert.equal(lastCost?.metadata?.step, 'override')
  })

  test('explicit provider/model on a call overrides inherited models default', async ({ assert }) => {
    const m = createTestManager({ a: textModel('a', 'from chain') })
    const scoped = m.withDefaults({ models: [resolved('a', 'k:1')] })

    const res = await scoped.generateText({ provider: 'main', model: 'main', prompt: 'hi' })
    assert.equal(res.text, 'from main')
    assert.equal(res.provider, 'main')
  })

  test('chaining withDefaults composes outer and inner defaults cleanly', async ({ assert }) => {
    const m = createTestManager({
      a: textModel('a', 'from a'),
      b: textModel('b', 'from b'),
    })
    const seen: string[] = []
    const outer = m.withDefaults({
      models: [resolved('a', 'k:1')],
      onEvent: (e) => {
        if (e.type === 'call:completed') seen.push(`outer:${e.model}`)
      },
    })
    const inner = outer.withDefaults({
      models: [resolved('b', 'k:2')],
      onEvent: (e) => {
        if (e.type === 'call:completed') seen.push(`inner:${e.model}`)
      },
    })

    const res = await inner.generateText({ prompt: 'hi' })
    assert.equal(res.model, 'b')
    assert.deepEqual(seen, ['outer:b', 'inner:b'])
  })

  test('scoped.agent() inherits bound models and defaults', async ({ assert }) => {
    const m = createTestManager({ a: textModel('a', 'from agent chain') })
    const promptConfig: AgentPromptConfig = {
      id: 'writer',
      description: 'Writes',
      mode: 'subagent',
      stopSteps: 2,
      skills: [],
      skillEntries: [],
      skillPrompts: {},
      skillLoading: 'eager',
      permissions: {},
      phases: [],
      systemPrompt: 'SYSTEM',
      eagerSystemPrompt: 'SYSTEM',
      body: 'SYSTEM',
    }
    ;(m.getAgentLoader() as any).loadAgentPrompt = async () => promptConfig

    const scoped = m.withDefaults({ models: [resolved('a', 'k:1')] })
    const runner = await scoped.agent('writer')
    const res = await runner.run('hello')
    assert.equal(res.text, 'from agent chain')
    assert.equal(res.model, 'a')
  })

  test('scoped.agent() keeps bound models when manifest specifies model/provider unless explicitly overridden', async ({
    assert,
  }) => {
    const m = createTestManager({ a: textModel('a', 'from agent chain') })
    const promptConfig: AgentPromptConfig = {
      id: 'writer',
      description: 'Writes',
      mode: 'subagent',
      model: 'main',
      provider: 'main',
      stopSteps: 2,
      skills: [],
      skillEntries: [],
      skillPrompts: {},
      skillLoading: 'eager',
      permissions: {},
      phases: [],
      systemPrompt: 'SYSTEM',
      eagerSystemPrompt: 'SYSTEM',
      body: 'SYSTEM',
    }
    ;(m.getAgentLoader() as any).loadAgentPrompt = async () => promptConfig

    const scoped = m.withDefaults({ models: [resolved('a', 'k:1')] })
    const runner = await scoped.agent('writer')
    const inherited = await runner.run('hello')
    assert.equal(inherited.text, 'from agent chain')
    assert.equal(inherited.model, 'a')

    const overridden = await runner.run({ model: 'main', provider: 'main', prompt: 'override' })
    assert.equal(overridden.text, 'from main')
    assert.equal(overridden.provider, 'main')
  })

  test('scoped.agent() keeps bound provider/model when manifest specifies model/provider', async ({ assert }) => {
    const m = new AiManager(
      defineConfig({
        default: 'main',
        providers: {
          main: { driver: 'custom', factory: () => textModel('main', 'from main'), defaultModel: 'main' },
          alt: { driver: 'custom', factory: () => textModel('alt', 'from alt'), defaultModel: 'alt' },
        },
        catalog: { autoPricing: false },
      }),
      { info() {}, warn() {}, error() {}, debug() {} }
    )
    const promptConfig: AgentPromptConfig = {
      id: 'writer',
      description: 'Writes',
      mode: 'subagent',
      model: 'main',
      provider: 'main',
      stopSteps: 2,
      skills: [],
      skillEntries: [],
      skillPrompts: {},
      skillLoading: 'eager',
      permissions: {},
      phases: [],
      systemPrompt: 'SYSTEM',
      eagerSystemPrompt: 'SYSTEM',
      body: 'SYSTEM',
    }
    ;(m.getAgentLoader() as any).loadAgentPrompt = async () => promptConfig

    const scoped = m.withDefaults({ provider: 'alt', model: 'alt' })
    const runner = await scoped.agent('writer')
    const inherited = await runner.run('hello')
    assert.equal(inherited.text, 'from alt')
    assert.equal(inherited.provider, 'alt')

    const overridden = await runner.run({ provider: 'main', model: 'main', prompt: 'override' })
    assert.equal(overridden.text, 'from main')
    assert.equal(overridden.provider, 'main')
  })
})

test.group('AiConfig DX defaults & catalog resolver', () => {
  test('defaultModels runs when call omits models, provider, and model', async ({ assert }) => {
    const m = createTestManager(
      { a: textModel('a', 'from defaultModels') },
      { defaultModels: [resolved('a', 'k:1')] }
    )

    const fromDefault = await m.generateText({ prompt: 'hi' })
    assert.equal(fromDefault.text, 'from defaultModels')

    const explicit = await m.generateText({ provider: 'main', prompt: 'hi' })
    assert.equal(explicit.text, 'from main')
  })

  test('resolver: "catalog" resolves string model refs using config.providers', async ({ assert }) => {
    const received: Array<{ apiKey?: string; baseURL?: string; headers?: Record<string, string> }> = []
    const factories = new ProviderFactoryRegistry()
    factories.register('@ai-sdk/openai', (settings) => {
      received.push({ apiKey: settings.apiKey, baseURL: settings.baseURL, headers: settings.headers })
      return { languageModel: (id: string) => textModel(id, 'resolved ok') } as never
    })
    const catalog = new ModelsDevSource({
      overridePath: undefined,
      systemProviders: { fallback: true, acp: false },
    })
    // Seed in-memory catalog without hitting the network
    ;(catalog as any).load = async () => ({
      openai: {
        id: 'openai',
        name: 'OpenAI',
        env: ['OPENAI_API_KEY'],
        npm: '@ai-sdk/openai',
        api: 'https://api.openai.com/v1',
        models: {
          'gpt-6-sol': { id: 'gpt-6-sol', name: 'GPT-6 Sol', headers: { 'X-Cat': '1' } },
        },
      },
    })

    const m = new AiManager(
      defineConfig({
        default: 'openai',
        providers: {
          openai: {
            driver: 'openai',
            apiKey: 'sk-from-config',
            baseURL: 'https://proxy.example/v1',
            headers: { 'X-Custom': '2' },
          },
        },
        resolver: 'catalog',
        catalog: { autoPricing: false },
        languageModels: new LanguageModelFactory({ factories }),
      }),
      { catalog, logger: { info() {}, warn() {}, error() {}, debug() {} } }
    )

    const res = await m.generateText({
      models: ['openai/gpt-6-sol'],
      prompt: 'hi',
    })
    assert.equal(res.text, 'resolved ok')
    assert.equal(received[0]?.apiKey, 'sk-from-config')
    assert.equal(received[0]?.baseURL, 'https://proxy.example/v1')
    assert.deepEqual(received[0]?.headers, { 'X-Cat': '1', 'X-Custom': '2' })
  })

  test('resolver: "catalog" maps aliased default provider driver to catalog provider ID for unprefixed refs', async ({
    assert,
  }) => {
    const received: Array<{ apiKey?: string }> = []
    const factories = new ProviderFactoryRegistry()
    factories.register('@ai-sdk/google', (settings) => {
      received.push({ apiKey: settings.apiKey })
      return { languageModel: (id: string) => textModel(id, `gemini:${id}`) } as never
    })
    const catalog = new ModelsDevSource({
      overridePath: undefined,
      systemProviders: { fallback: true, acp: false },
    })
    ;(catalog as any).load = async () => ({
      google: {
        id: 'google',
        name: 'Google',
        env: ['GEMINI_API_KEY'],
        npm: '@ai-sdk/google',
        models: {
          'gemini-3.5-flash': { id: 'gemini-3.5-flash', name: 'Gemini 3.5 Flash' },
        },
      },
    })

    const m = new AiManager(
      defineConfig({
        default: 'gemini',
        providers: {
          gemini: {
            driver: 'google',
            apiKey: 'AIza-test-google-key',
          },
        },
        resolver: 'catalog',
        catalog: { autoPricing: false },
        languageModels: new LanguageModelFactory({ factories }),
      }),
      { catalog, logger: { info() {}, warn() {}, error() {}, debug() {} } }
    )

    const res = await m.generateText({
      models: ['gemini-3.5-flash'],
      prompt: 'hi',
    })
    assert.equal(res.text, 'gemini:gemini-3.5-flash')
    assert.equal(res.provider, 'google')
    assert.equal(received[0]?.apiKey, 'AIza-test-google-key')
  })

  test('config.jsonRecovery strips prose around JSON by default', async ({ assert }) => {
    const m = createTestManager(
      { a: textModel('a', 'Here is your JSON:\n{"ok":true}') },
      { jsonRecovery: true, defaultModels: [resolved('a', 'k:1')] }
    )

    const res = await m.generateText({
      prompt: 'hi',
      schema: z.object({ ok: z.boolean() }),
    })
    assert.deepEqual(res.output, { ok: true })
  })

  test('config.fetch, timeoutMs and acp options reach lazy LanguageModelFactory and catalog', async ({ assert }) => {
    const customFetch = (async () => new Response('{}')) as unknown as typeof fetch
    const m = new AiManager(
      defineConfig({
        default: 'main',
        providers: { main: { driver: 'custom', factory: () => textModel('m', 'ok'), defaultModel: 'm' } },
        catalog: { autoPricing: false },
        fetch: customFetch,
        timeoutMs: 12_345,
        acp: { permissionPolicy: 'allow', inheritEnv: true, shareDriver: false, env: { HTTPS_PROXY: 'http://p:8080' } },
      }),
      { info() {}, warn() {}, error() {}, debug() {} }
    )

    const lm = (m as any).languageModels as any
    assert.strictEqual(lm.transport, customFetch)
    assert.equal(lm.timeoutMs, 12_345)
    assert.equal(lm.acp.permissionPolicy, 'allow')
    assert.equal(lm.acp.inheritEnv, true)
    assert.equal(lm.acp.shareDriver, false)
    assert.deepEqual(lm.acp.env, { HTTPS_PROXY: 'http://p:8080' })
    assert.strictEqual(lm.acp.confirmation, m.getConfirmationService())
    await m.shutdown()
  })
})

test.group('streamText.consume(), ChatBuilder & AgentRunner DX', () => {
  test('streamText({ schema, tools, conversation }).consume() returns output, toolCalls, steps, costUsd and conversation', async ({
    assert,
  }) => {
    let step = 0
    const toolAndJsonModel = new MockLanguageModelV4({
      provider: 'mock',
      modelId: 's1',
      doStream: async () => {
        step++
        if (step === 1) {
          return {
            stream: convertArrayToReadableStream([
              { type: 'stream-start', warnings: [] },
              { type: 'tool-call', toolCallId: 'c1', toolName: 'ping', input: '{}' },
              { type: 'finish', finishReason: finish('tool-calls'), usage: usage(5, 3) },
            ]),
          }
        }
        return {
          stream: convertArrayToReadableStream([
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: '{"answer":42}' },
            { type: 'text-end', id: '1' },
            { type: 'finish', finishReason: finish('stop'), usage: usage(7, 4) },
          ]),
        }
      },
    })

    const m = createTestManager(
      { s1: toolAndJsonModel },
      {
        budget: { pricing: { s1: { input: 1, output: 2 } } },
      }
    )
    const conv = await m.conversations.start('u1')
    const ping = tool({ description: 'ping', inputSchema: z.object({}), execute: async () => 'pong' })

    const stream = await m.streamText({
      models: [resolved('s1', 'k:1')],
      prompt: 'go',
      maxSteps: 3,
      tools: { ping },
      schema: z.object({ answer: z.number() }),
      conversation: { id: conv.id, owner: 'u1' },
    })

    const result = await stream.consume()
    assert.deepEqual(result.output, { answer: 42 })
    assert.isArray(result.steps)
    assert.lengthOf(result.steps!, 2)
    assert.isArray(result.toolResults)
    assert.lengthOf(result.toolResults!, 1)
    assert.isNumber(result.costUsd)
    assert.isAbove(result.costUsd!, 0)
    assert.deepEqual(result.conversation, { id: conv.id, version: 1 })
  })

  test('chat() builder supports models, schema, jsonRecovery, budget and stream', async ({ assert }) => {
    const m = createTestManager({ a: textModel('a', 'prefix {"v":"ok"}') })
    const budget = new BudgetEnforcer({ perSessionMaxTokens: 500 })

    const gen = await m
      .chat()
      .models([resolved('a', 'k:1')])
      .system('be concise')
      .user('hi')
      .schema(z.object({ v: z.string() }))
      .jsonRecovery()
      .budget({ enforcer: budget })
      .generate()

    assert.deepEqual(gen.output, { v: 'ok' })

    const streamRes = await m
      .chat()
      .models([resolved('a', 'k:1')])
      .user('hi')
      .schema(z.object({ v: z.string() }))
      .jsonRecovery()
      .stream()
    const consumed = await streamRes.consume()
    assert.deepEqual(consumed.output, { v: 'ok' })
  })

  test('AgentRunnerOptions supports models, budget, jsonRecovery and useManifestSchema', async ({ assert }) => {
    const m = createTestManager({ a: textModel('a', 'Text: {"score":9}') })
    const budget = new BudgetEnforcer({ perSessionMaxTokens: 500 })
    const promptConfig: AgentPromptConfig = {
      id: 'scorer',
      description: 'Scores',
      mode: 'subagent',
      stopSteps: 3,
      skills: [],
      skillEntries: [],
      skillPrompts: {},
      skillLoading: 'eager',
      outputSchema: z.object({ score: z.number() }),
      permissions: {},
      phases: [],
      systemPrompt: 'SCORE',
      eagerSystemPrompt: 'SCORE',
      body: 'SCORE',
    }
    ;(m.getAgentLoader() as any).loadAgentPrompt = async () => promptConfig

    const runner = (await m.agent('scorer')).withOptions({
      models: [resolved('a', 'k:1')],
      budget: { enforcer: budget },
      jsonRecovery: true,
      useManifestSchema: true,
    })

    const res = await runner.run('score this')
    assert.deepEqual(res.output, { score: 9 })
    assert.equal(budget.getSummary().sessionTokensUsed, 15)
  })
})
