import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from '@japa/runner'
import { AceFactory, IgnitorFactory } from '@adonisjs/core/factories'
import AiSyncCatalogCommand from '../../../commands/ai_sync_catalog.js'
import { CatalogModelResolver } from '../../../src/models/catalog_resolver.js'
import type { ModelsDevCatalog } from '../../../src/catalog/models_dev.js'

const SAMPLE_CATALOG: ModelsDevCatalog = {
  openai: {
    id: 'openai',
    name: 'OpenAI',
    env: ['OPENAI_API_KEY'],
    models: {
      'gpt-6-sol': { id: 'gpt-6-sol', name: 'GPT-6 Sol' },
    },
  },
}

async function makeAce(root: string) {
  const ignitor = new IgnitorFactory()
    .withCoreProviders()
    .withCoreConfig()
    .create(pathToFileURL(`${root}/`), { importer: (specifier) => import(specifier) })
  const ace = await new AceFactory().make(ignitor)
  await ace.app.init()
  ace.ui.switchMode('raw')
  return ace
}

test.group('ai:sync-catalog command', (group) => {
  let root: string
  group.each.setup(() => {
    root = mkdtempSync(join(tmpdir(), 'adonis-ai-sync-catalog-'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture', type: 'module' }))
    return () => rmSync(root, { recursive: true, force: true })
  })

  test('commandName=ai:sync-catalog, BaseCommand, startApp=true', ({ assert }) => {
    assert.equal(AiSyncCatalogCommand.commandName, 'ai:sync-catalog')
    assert.equal(AiSyncCatalogCommand.options.startApp, true)
  })

  test('CatalogModelResolver.invalidateCache exists', ({ assert }) => {
    assert.isFunction(CatalogModelResolver.invalidateCache)
    CatalogModelResolver.invalidateCache()
  })

  test('no network: injected ModelsDevCatalog is used and nothing is fetched', async ({ assert }) => {
    const ace = await makeAce(root)
    const command = await ace.create(AiSyncCatalogCommand, [])
    command.modelsDevCatalog = SAMPLE_CATALOG

    let fetchCalled = false
    const realFetch = globalThis.fetch
    globalThis.fetch = (async () => {
      fetchCalled = true
      throw new Error('network must not be used in tests')
    }) as typeof fetch
    try {
      await command.run()
    } finally {
      globalThis.fetch = realFetch
    }

    assert.isFalse(fetchCalled)
    assert.notEqual(command.exitCode, 1)
  })

  test('no network: injected ModelsDevCatalog passed to run()', async ({ assert }) => {
    const ace = await makeAce(root)
    const command = await ace.create(AiSyncCatalogCommand, [])
    let fetchCalled = false
    const realFetch = globalThis.fetch
    globalThis.fetch = (async () => {
      fetchCalled = true
      throw new Error('network must not be used')
    }) as typeof fetch
    try {
      await command.run(SAMPLE_CATALOG)
    } finally {
      globalThis.fetch = realFetch
    }
    assert.isFalse(fetchCalled)
  })

  test('uses app.container.make("ai") and ModelsDevSource.refresh + resetCache when no injection', async ({ assert }) => {
    const ace = await makeAce(root)
    const calls: string[] = []
    const fakeSource = {
      resetCache() {
        calls.push('resetCache')
      },
      async refresh() {
        calls.push('refresh')
        return SAMPLE_CATALOG
      },
    }
    const fakeAi = { getCatalog: () => fakeSource }
    ace.app.container.bindValue('ai', fakeAi as never)

    const command = await ace.create(AiSyncCatalogCommand, [])
    await command.run()

    assert.deepEqual(calls, ['resetCache', 'refresh'])
  })
})
