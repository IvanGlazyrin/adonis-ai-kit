import { MockLanguageModelV4, convertArrayToReadableStream } from 'ai/test'
import { AiManager } from '../../../../src/ai_manager.js'
import { defineConfig } from '../../../../src/define_config.js'
import { LanguageModelFactory, ProviderFactoryRegistry, type ResolvedModel } from '../../../../src/models/index.js'

export const usage = (inp: number, out: number) => ({
  inputTokens: { total: inp, noCache: inp, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: out, text: out, reasoning: 0 },
})

export const finish = (unified: 'stop' | 'tool-calls' = 'stop') => ({ unified, raw: unified })

export const textModel = (id: string, text: string) =>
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

export const resolved = (modelID: string, credentialKey: string): ResolvedModel => ({
  providerID: 'mock',
  modelID,
  npm: 'mock-pkg',
  credentialKey,
})

export const createTestManager = (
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
