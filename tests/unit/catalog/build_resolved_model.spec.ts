import { test } from '@japa/runner'
import { ModelsDevSource } from '../../../src/catalog/source.js'

test.group('ModelsDevSource.buildResolvedModel', () => {
  test('enriches npm, apiUrl and headers from catalog and preserves conditional credentialKey', async ({ assert }) => {
    const source = new ModelsDevSource({ systemProviders: { fallback: false, acp: false } })
    ;(source as any).load = async () => ({
      openrouter: {
        id: 'openrouter',
        name: 'OpenRouter',
        env: ['OPENROUTER_API_KEY'],
        npm: '@openrouter/ai-sdk-provider',
        api: 'https://openrouter.ai/api/v1',
        models: {
          'anthropic/claude-sonnet-4': {
            id: 'anthropic/claude-sonnet-4',
            name: 'Claude Sonnet 4',
            headers: { 'HTTP-Referer': 'https://example.com' },
          },
        },
      },
    })

    const withKey = await source.buildResolvedModel({
      providerId: 'openrouter',
      modelId: 'anthropic/claude-sonnet-4',
      apiKey: 'sk-or-123',
      credentialKey: 'key:7',
    })
    assert.deepEqual(withKey, {
      providerID: 'openrouter',
      modelID: 'anthropic/claude-sonnet-4',
      apiUrl: 'https://openrouter.ai/api/v1',
      npm: '@openrouter/ai-sdk-provider',
      apiKey: 'sk-or-123',
      headers: { 'HTTP-Referer': 'https://example.com' },
      credentialKey: 'key:7',
    })

    const withoutKey = await source.buildResolvedModel({
      providerId: 'custom-oa',
      modelId: 'my-model',
      protocol: 'openai-compatible',
      apiUrl: 'https://llm.internal/v1',
      apiKey: 'k1',
    })
    assert.deepEqual(withoutKey, {
      providerID: 'custom-oa',
      modelID: 'my-model',
      apiUrl: 'https://llm.internal/v1',
      npm: '@ai-sdk/openai-compatible',
      apiKey: 'k1',
    })
    assert.notProperty(withoutKey, 'credentialKey')
  })
})
