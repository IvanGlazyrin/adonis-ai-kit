import { test } from '@japa/runner'
import { z } from 'zod'
import { AiManager } from '../../../src/ai_manager.js'
import { ModelsDevSource } from '../../../src/catalog/source.js'
import { defineConfig } from '../../../src/define_config.js'
import { LanguageModelFactory, ProviderFactoryRegistry } from '../../../src/models/index.js'
import { createTestManager, resolved, textModel } from './helpers/dx_helpers.js'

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
