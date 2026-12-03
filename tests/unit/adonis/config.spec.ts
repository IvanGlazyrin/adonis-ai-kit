import { test } from '@japa/runner'
import { appConfigPath, configGet, configSet, defineAiConfigProvider } from '../../../src/adonis/index.js'
import { configProvider } from '@adonisjs/core'

function configApp() {
  const store: Record<string, unknown> = { ai: { default: 'openai' }, appName: 'kit' }
  return {
    appRoot: '/x',
    configPath: (f: string) => `/x/config/${f}`,
    config: {
      get(key: string, def?: unknown) {
        const parts = key.split('.')
        let cur: any = store
        for (const p of parts) {
          if (cur === null || cur === undefined || typeof cur !== 'object') return def
          cur = cur[p]
        }
        return cur === undefined ? def : cur
      },
      set(key: string, value: unknown) {
        const parts = key.split('.')
        let cur: any = store
        for (let i = 0; i < parts.length - 1; i++) {
          cur[parts[i]] ??= {}
          cur = cur[parts[i]]
        }
        cur[parts[parts.length - 1]] = value
      },
      has(key: string) {
        return this.get(key) !== undefined
      },
    },
  } as any
}

test('configGet reads app.config with dot-notation + default', ({ assert }) => {
  const app = configApp()
  assert.equal(configGet(app, 'ai.default'), 'openai')
  assert.equal(configGet(app, 'appName'), 'kit')
  assert.equal(configGet(app, 'ai.missing', 'fallback'), 'fallback')
  assert.isUndefined(configGet(app, 'ai.missing'))
})

test('configSet writes app.config', ({ assert }) => {
  const app = configApp()
  configSet(app, 'ai.default', 'anthropic')
  assert.equal(configGet(app, 'ai.default'), 'anthropic')
  configSet(app, 'ai.providers.openai.apiKey', 'sk-x')
  assert.equal(configGet(app, 'ai.providers.openai.apiKey'), 'sk-x')
})

test('appConfigPath uses app.configPath', ({ assert }) => {
  const app = configApp()
  assert.equal(appConfigPath(app, 'ai.ts'), '/x/config/ai.ts')
})

test('defineAiConfigProvider returns an Adonis configProvider', async ({ assert }) => {
  const provider = defineAiConfigProvider({
    default: 'openai',
    providers: { openai: { driver: 'openai', apiKey: 'sk-x' } },
  })
  // configProvider.create shape
  assert.isObject(provider)
  assert.equal((provider as any).type, 'provider')
  assert.isFunction((provider as any).resolver ?? (provider as any).resolve ?? (provider as any).create)

  const resolved = await configProvider.resolve(configApp(), provider)
  assert.isObject(resolved)
  assert.equal((resolved as any).default, 'openai')
})

test('defineAiConfigProvider accepts an app resolver', async ({ assert }) => {
  const provider = defineAiConfigProvider(async (app: any) => ({
    default: 'openai',
    providers: { openai: { driver: 'openai', apiKey: app.config.get('appName') } },
  }))
  const resolved = await configProvider.resolve(configApp(), provider)
  assert.equal((resolved as any).providers.openai.apiKey, 'kit')
})

