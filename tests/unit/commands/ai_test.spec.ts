import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from '@japa/runner'
import { AceFactory, IgnitorFactory } from '@adonisjs/core/factories'
import AiTestCommand from '../../../commands/ai_test.js'

const SECRET = 'sk-supersecret-test-key-1234567890'

function fakeAi() {
  const calls: Array<{ ref: string; options?: unknown }> = []
  return {
    calls,
    getConfig() {
      return { default: 'openai', providers: { openai: { driver: 'openai', apiKey: SECRET, defaultModel: 'gpt-6-sol' } } }
    },
    getCircuitBreaker() {
      return { getStats: () => ({ state: 'closed' }), resetAll() {}, reset() {} }
    },
    getCostTracker() {
      return { getTotalCost: () => 0, getTotalTokens: () => 0 }
    },
    async testModel(ref: string, options?: unknown) {
      calls.push({ ref, options })
      return { ok: true, provider: 'openai', model: 'gpt-6-sol', latencyMs: 1, response: 'PONG' }
    },
  }
}

test.group('ai:test command', (group) => {
  let root: string
  group.each.setup(() => {
    root = mkdtempSync(join(tmpdir(), 'adonis-ai-test-cmd-'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture', type: 'module' }))
    return () => rmSync(root, { recursive: true, force: true })
  })

  test('commandName=ai:test, startApp=true, uses AiManager.testModel', async ({ assert }) => {
    assert.equal(AiTestCommand.commandName, 'ai:test')
    assert.equal(AiTestCommand.options.startApp, true)

    const ignitor = new IgnitorFactory()
      .withCoreProviders()
      .withCoreConfig()
      .create(pathToFileURL(`${root}/`), { importer: (specifier) => import(specifier) })
    const ace = await new AceFactory().make(ignitor)
    await ace.app.init()
    ace.ui.switchMode('raw')

    const ai = fakeAi()
    ace.app.container.bindValue('ai', ai as never)

    const command = await ace.create(AiTestCommand, ['--provider=openai'])
    await command.exec()

    assert.lengthOf(ai.calls, 1)
    assert.equal(ai.calls[0].ref, 'openai')
    assert.isFalse(ace.ui.logger.getLogs().some((l) => l.message.includes(SECRET)))
  })

  test('failed testModel results are surfaced with safeMessage; secrets are masked', async ({ assert }) => {
    const ignitor = new IgnitorFactory()
      .withCoreProviders()
      .withCoreConfig()
      .create(pathToFileURL(`${root}/`), { importer: (specifier) => import(specifier) })
    const ace = await new AceFactory().make(ignitor)
    await ace.app.init()
    ace.ui.switchMode('raw')

    const ai = {
      getConfig: () => ({ default: 'openai', providers: { openai: { driver: 'openai', apiKey: SECRET, defaultModel: 'gpt-6-sol' } } }),
      getCircuitBreaker: () => ({ getStats: () => ({ state: 'open' }) }),
      getCostTracker: () => ({ getTotalCost: () => 0, getTotalTokens: () => 0 }),
      testModel: async () => ({
        ok: false,
        provider: 'openai',
        model: 'gpt-6-sol',
        latencyMs: 2,
        errorClass: 'auth',
        safeMessage: `auth failed for key ${SECRET}`.split(SECRET).join('****'),
      }),
    }
    ace.app.container.bindValue('ai', ai as never)

    const command = await ace.create(AiTestCommand, ['--provider=openai'])
    await command.exec()

    const logs = ace.ui.logger.getLogs().map((l) => l.message).join('\n')
    assert.include(logs, '✖ FAILED')
    assert.notInclude(logs, SECRET)
  })
})
