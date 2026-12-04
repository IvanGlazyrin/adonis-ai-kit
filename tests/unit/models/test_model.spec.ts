import { test } from '@japa/runner'
import { APICallError } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { AiManager } from '../../../src/ai_manager.js'
import { defineConfig } from '../../../src/define_config.js'
import {
  LanguageModelFactory,
  ProviderFactoryRegistry,
  sanitizeModelTestError,
  testLanguageModel,
} from '../../../src/models/index.js'

const okModel = new MockLanguageModelV4({
  provider: 'mock',
  modelId: 'm1',
  doGenerate: async () => ({
    content: [{ type: 'text', text: 'OK' }],
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: {
      inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 2, text: 2, reasoning: 0 },
    },
    warnings: [],
  }),
})

test.group('testLanguageModel & ai.testModel', () => {
  test('sanitizeModelTestError redacts API keys, bearer tokens and explicit secrets', ({ assert }) => {
    const raw =
      'Auth failed with Bearer secret-token-12345, Bearer abc/def+ghi=, sk-proj-abcdefghijklmnop, AIzaSyDummySecretKey12345, https://x.test?key=query_secret_99, api_key=my_secret_value+x==, literal=abcd1234secret'
    const sanitized = sanitizeModelTestError(raw, ['abcd1234secret'])
    assert.notInclude(sanitized, 'secret-token-12345')
    assert.notInclude(sanitized, 'abc/def+ghi=')
    assert.notInclude(sanitized, 'abcdefghijklmnop')
    assert.notInclude(sanitized, 'AIzaSyDummySecretKey12345')
    assert.notInclude(sanitized, 'query_secret_99')
    assert.notInclude(sanitized, 'my_secret_value+x==')
    assert.notInclude(sanitized, 'abcd1234secret')
    assert.include(sanitized, '****')
  })

  test('testLanguageModel succeeds for ModelTestTarget and classifies + redacts failures', async ({ assert }) => {
    const factories = new ProviderFactoryRegistry()
    factories.register('@ai-sdk/openai', () => ({ languageModel: () => okModel }) as never)
    const factory = new LanguageModelFactory({ factories })

    const ok = await testLanguageModel(
      { providerId: 'openai', modelId: 'gpt-6-sol', protocol: 'openai', apiKey: 'sk-test-1234567890' },
      { factory }
    )
    assert.isTrue(ok.ok)
    assert.equal(ok.provider, 'openai')
    assert.equal(ok.model, 'gpt-6-sol')
    assert.equal(ok.response, 'OK')
    assert.isAtLeast(ok.latencyMs, 0)

    const failingFactory = new ProviderFactoryRegistry()
    failingFactory.register(
      '@ai-sdk/openai',
      () =>
        ({
          languageModel: () =>
            new MockLanguageModelV4({
              provider: 'openai',
              modelId: 'gpt-6-sol',
              doGenerate: async () => {
                throw new APICallError({
                  message: 'Invalid token sk-user-secret-999999999999',
                  url: 'https://api.openai.com',
                  requestBodyValues: {},
                  statusCode: 401,
                  isRetryable: false,
                })
              },
            }),
        }) as never
    )
    const failRes = await testLanguageModel(
      { providerId: 'openai', modelId: 'gpt-6-sol', protocol: 'openai', apiKey: 'sk-user-secret-999999999999' },
      { factory: new LanguageModelFactory({ factories: failingFactory }) }
    )
    assert.isFalse(failRes.ok)
    assert.equal(failRes.errorClass, 'auth_error')
    assert.notInclude(failRes.safeMessage ?? '', 'sk-user-secret-999999999999')
  })

  test('ai.testModel works with configured providers and never touches breaker or cost tracker', async ({ assert }) => {
    const m = new AiManager(
      defineConfig({
        default: 'main',
        providers: {
          main: { driver: 'custom', factory: () => okModel, defaultModel: 'm1' },
          broken: {
            driver: 'custom',
            defaultModel: 'b1',
            factory: () =>
              new MockLanguageModelV4({
                provider: 'broken',
                modelId: 'b1',
                doGenerate: async () => {
                  throw new APICallError({
                    message: 'Unauthorized Bearer my-bearer-secret-token',
                    url: 'http://x',
                    requestBodyValues: {},
                    statusCode: 401,
                    isRetryable: false,
                  })
                },
              }),
          },
        },
        catalog: { autoPricing: false },
      }),
      { info() {}, warn() {}, error() {}, debug() {} }
    )

    const ok = await m.testModel('main')
    assert.isTrue(ok.ok, ok.safeMessage)
    assert.equal(ok.response, 'OK')

    const bad = await m.testModel('broken')
    assert.isFalse(bad.ok)
    assert.equal(bad.errorClass, 'auth_error')
    assert.notInclude(bad.safeMessage ?? '', 'my-bearer-secret-token')

    assert.equal(m.getCostTracker().getTotalTokens(), 0)
    assert.equal(m.getCircuitBreaker().getStats('broken:b1').failures, 0)
  })

  test('ai.testModel still tests configured custom providers when resolver is "catalog"', async ({ assert }) => {
    const m = new AiManager(
      defineConfig({
        default: 'main',
        resolver: 'catalog',
        providers: {
          main: { driver: 'custom', factory: () => okModel, defaultModel: 'm1' },
        },
        catalog: { autoPricing: false },
      }),
      { info() {}, warn() {}, error() {}, debug() {} }
    )

    const ok = await m.testModel('main')
    assert.isTrue(ok.ok, ok.safeMessage)
    assert.equal(ok.provider, 'main')
    assert.equal(ok.response, 'OK')
  })

  test('testLanguageModel and ai.testModel redact custom apiKey values from resolver and configured providers', async ({
    assert,
  }) => {
    const resolverSecret = 'custom-key-99!'
    const resolverFactories = new ProviderFactoryRegistry()
    resolverFactories.register(
      '@ai-sdk/openai',
      () =>
        ({
          languageModel: () =>
            new MockLanguageModelV4({
              provider: 'openai',
              modelId: 'm',
              doGenerate: async () => {
                throw new Error(`Rejected ${resolverSecret}`)
              },
            }),
        }) as never
    )
    const fromResolver = await testLanguageModel('openai/m', {
      factory: new LanguageModelFactory({ factories: resolverFactories }),
      resolver: {
        resolve: async () => ({
          providerID: 'openai',
          modelID: 'm',
          npm: '@ai-sdk/openai',
          apiKey: resolverSecret,
        }),
      },
    })
    assert.isFalse(fromResolver.ok)
    assert.notInclude(fromResolver.safeMessage ?? '', resolverSecret)

    const configuredSecret = 'cfg-key-42!'
    const m = new AiManager(
      defineConfig({
        default: 'broken',
        providers: {
          broken: {
            driver: 'custom',
            apiKey: configuredSecret,
            defaultModel: 'b1',
            factory: () => {
              throw new Error(`Init failed with ${configuredSecret}`)
            },
          } as never,
        },
        catalog: { autoPricing: false },
      }),
      { info() {}, warn() {}, error() {}, debug() {} }
    )
    const fromConfigured = await m.testModel('broken')
    assert.isFalse(fromConfigured.ok)
    assert.notInclude(fromConfigured.safeMessage ?? '', configuredSecret)
  })
})
