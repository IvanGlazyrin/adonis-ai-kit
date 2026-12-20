import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from '@japa/runner'
import Configure from '@adonisjs/core/commands/configure'
import { AceFactory, IgnitorFactory } from '@adonisjs/core/factories'
import { configure } from '../../configure.js'
import { stubsRoot } from '../../stubs/main.js'
import * as kit from '../../src/index.js'

const ADONISRC = `import { defineConfig } from '@adonisjs/core/app'

export default defineConfig({
  commands: [() => import('@adonisjs/core/commands')],
  providers: [() => import('@adonisjs/core/providers/app_provider')],
})
`

const START_ENV = `import { Env } from '@adonisjs/core/env'

export default await Env.create(new URL('../', import.meta.url), {
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
})
`

/** Same fixture rc file, but with a pre-existing `./config/ai.ts` meta file that must be kept as-is. */
const ADONISRC_WITH_AI_META_FILE = `import { defineConfig } from '@adonisjs/core/app'

export default defineConfig({
  commands: [() => import('@adonisjs/core/commands')],
  providers: [() => import('@adonisjs/core/providers/app_provider')],
  metaFiles: [
    {
      pattern: './config/ai.ts',
      reloadServer: false,
    },
  ],
})
`

/** A throwaway AdonisJS app on disk: just the files the codemods edit. */
function makeFixtureApp() {
  const root = mkdtempSync(join(tmpdir(), 'adonis-ai-configure-'))
  mkdirSync(join(root, 'start'))
  mkdirSync(join(root, 'config'))
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture', type: 'module' }))
  writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module: 'NodeNext' } }))
  writeFileSync(join(root, 'adonisrc.ts'), ADONISRC)
  writeFileSync(join(root, 'start/env.ts'), START_ENV)
  writeFileSync(join(root, '.env'), 'NODE_ENV=development\n')
  writeFileSync(join(root, '.env.example'), 'NODE_ENV=development\n')
  return root
}

/** Runs `node ace configure adonis-ai-kit` against the fixture app. */
async function runConfigure(root: string, publishMigration = false) {
  const ignitor = new IgnitorFactory()
    .withCoreProviders()
    .withCoreConfig()
    .create(pathToFileURL(`${root}/`), {
      importer: async (specifier) => {
        if (specifier === 'adonis-ai-kit') return { configure, stubsRoot }
        return import(specifier)
      },
    })
  const ace = await new AceFactory().make(ignitor)
  await ace.app.init()
  ace.ui.switchMode('raw')
  const command = await ace.create(Configure, ['adonis-ai-kit'])
  const trapped = command.prompt.trap('Publish the conversations migration? (needs @adonisjs/lucid)')
  if (publishMigration) trapped.accept()
  else trapped.reject()
  await command.exec()
  return command
}

test.group('configure', (group) => {
  // Each test boots a real AdonisJS app through Ignitor (some boot it twice). CI runners are
  // slower than the 2s Japa default, which produced "Test timeout" on the double-run tests.
  group.each.timeout(30_000)

  let root: string

  group.each.setup(() => {
    root = makeFixtureApp()
    return () => rmSync(root, { recursive: true, force: true })
  })

  test('configure registers provider, commands and config', async ({ assert }) => {
    const command = await runConfigure(root)

    assert.equal(command.exitCode, 0)
    const rc = readFileSync(join(root, 'adonisrc.ts'), 'utf-8')
    assert.include(rc, "import('adonis-ai-kit/providers/ai_provider')")
    assert.include(rc, "import('adonis-ai-kit/commands')")

    const config = readFileSync(join(root, 'config/ai.ts'), 'utf-8')
    assert.include(config, "import { defineConfig } from 'adonis-ai-kit'")
    assert.include(config, "import env from '#start/env'")
    assert.include(config, "default: 'openai'")
    assert.include(config, "apiKey: env.get('OPENAI_API_KEY')")

    const startEnv = readFileSync(join(root, 'start/env.ts'), 'utf-8')
    assert.include(startEnv, 'OPENAI_API_KEY')
    assert.include(startEnv, 'ANTHROPIC_API_KEY')
    assert.include(readFileSync(join(root, '.env'), 'utf-8'), 'OPENAI_API_KEY=')
    assert.include(readFileSync(join(root, '.env.example'), 'utf-8'), 'OPENAI_API_KEY=')
  })

  test('configure keeps an existing config/ai.ts', async ({ assert }) => {
    const mine = '// my own config, do not touch\nexport default {}\n'
    writeFileSync(join(root, 'config/ai.ts'), mine)

    await runConfigure(root)

    assert.equal(readFileSync(join(root, 'config/ai.ts'), 'utf-8'), mine)
  })

  test('running configure twice registers the provider and commands once', async ({ assert }) => {
    await runConfigure(root)
    await runConfigure(root)

    const rc = readFileSync(join(root, 'adonisrc.ts'), 'utf-8')
    assert.lengthOf(rc.match(/adonis-ai-kit\/providers\/ai_provider/g) ?? [], 1)
    assert.lengthOf(rc.match(/adonis-ai-kit\/commands/g) ?? [], 1)
  })

  test('configure defines OPENAI_API_KEY, ANTHROPIC_API_KEY, AI_APPROVAL_SECRET env vars', async ({ assert }) => {
    await runConfigure(root)

    const startEnv = readFileSync(join(root, 'start/env.ts'), 'utf-8')
    assert.include(startEnv, 'OPENAI_API_KEY')
    assert.include(startEnv, 'ANTHROPIC_API_KEY')
    assert.include(startEnv, 'AI_APPROVAL_SECRET')
    assert.include(startEnv, 'Env.schema.string.optional()')

    const dotEnv = readFileSync(join(root, '.env'), 'utf-8')
    assert.include(dotEnv, 'OPENAI_API_KEY=')
    assert.include(dotEnv, 'ANTHROPIC_API_KEY=')
    assert.include(dotEnv, 'AI_APPROVAL_SECRET=')

    // generated AI_APPROVAL_SECRET value is NOT written to .env.example (omitFromExample -> empty value)
    const example = readFileSync(join(root, '.env.example'), 'utf-8')
    assert.include(example, 'OPENAI_API_KEY=')
    assert.include(example, 'ANTHROPIC_API_KEY=')
    assert.notMatch(example, /AI_APPROVAL_SECRET=.+/)
  })

  test('AI_APPROVAL_SECRET generated value in .env is random and not hardcoded in the stub', async ({ assert }) => {
    await runConfigure(root)
    const dotEnv = readFileSync(join(root, '.env'), 'utf-8')
    const match = dotEnv.match(/AI_APPROVAL_SECRET=(.*)/)
    assert.isNotNull(match)
    const generated = match![1].trim()
    // 32 random bytes base64-encoded => 44 chars, not empty, not a known constant
    assert.isAtLeast(generated.length, 32)
    assert.notEqual(generated, 'x'.repeat(32))

    const stub = readFileSync(join(stubsRoot, 'config/ai.stub'), 'utf-8')
    assert.include(stub, 'approvals')
    assert.include(stub, 'AI_APPROVAL_SECRET')
    assert.notInclude(stub, generated)
  })

  test('configure registers provider and adonis-ai-kit/commands', async ({ assert }) => {
    await runConfigure(root)
    const rc = readFileSync(join(root, 'adonisrc.ts'), 'utf-8')
    assert.include(rc, "import('adonis-ai-kit/providers/ai_provider')")
    assert.include(rc, "import('adonis-ai-kit/commands')")
  })

  test('configure registers ./config/ai.ts as a reload-triggering meta file once', async ({ assert }) => {
    await runConfigure(root)
    await runConfigure(root)

    const rc = readFileSync(join(root, 'adonisrc.ts'), 'utf-8')
    // AdonisJS HMR watches `adonisrc.ts` metaFiles (`app.rcFile.metaFiles`), not `app.metaFiles`.
    assert.lengthOf(rc.match(/pattern:\s*'\.\/config\/ai\.ts'/g) ?? [], 1)
    assert.match(rc, /reloadServer:\s*true/)
  })

  test('configure registers agent directories as HMR meta files when they exist', async ({ assert }) => {
    mkdirSync(join(root, 'resources/agent-configs'), { recursive: true })
    mkdirSync(join(root, 'resources/agent-skills'), { recursive: true })

    await runConfigure(root)
    await runConfigure(root)

    const rc = readFileSync(join(root, 'adonisrc.ts'), 'utf-8')
    assert.include(rc, './config/ai.ts')
    // both patterns are registered once, with reloadServer: true, after a second run
    assert.lengthOf(rc.match(/pattern:\s*'\.\/resources\/agent-configs\/\*\*\/\*\.md'/g) ?? [], 1)
    assert.lengthOf(rc.match(/pattern:\s*'\.\/resources\/agent-skills\/\*\*\/\*'/g) ?? [], 1)
    assert.match(rc, /pattern:\s*'\.\/resources\/agent-configs\/\*\*\/\*\.md',\s*reloadServer:\s*true/)
    assert.match(rc, /pattern:\s*'\.\/resources\/agent-skills\/\*\*\/\*',\s*reloadServer:\s*true/)
  })

  test('configure does not add agent meta files when the directories are absent', async ({ assert }) => {
    await runConfigure(root)
    const rc = readFileSync(join(root, 'adonisrc.ts'), 'utf-8')
    assert.notInclude(rc, 'agent-configs')
    assert.notInclude(rc, 'agent-skills')
  })

  test('configure keeps an existing ./config/ai.ts meta file untouched', async ({ assert }) => {
    writeFileSync(join(root, 'adonisrc.ts'), ADONISRC_WITH_AI_META_FILE)

    await runConfigure(root)

    const rc = readFileSync(join(root, 'adonisrc.ts'), 'utf-8')
    assert.lengthOf(rc.match(/pattern:\s*'\.\/config\/ai\.ts'/g) ?? [], 1)
    assert.match(rc, /reloadServer:\s*false/)
    assert.notMatch(rc, /reloadServer:\s*true/)
  })

  test('configure creates the conversations migration only when confirmed', async ({ assert }) => {
    await runConfigure(root, false)
    const migrationsDir = join(root, 'database/migrations')
    assert.isFalse(existsSync(migrationsDir))

    await runConfigure(root, true)
    assert.isTrue(existsSync(migrationsDir))
    const files = readdirSync(migrationsDir)
    // conversations migration + `llm_cost_records` migration (`llmCostRecordsMigrationStub`); not only a note
    assert.lengthOf(files, 2)
    const conversationsFile = files.find((f) => /_create_ai_conversations_tables\.ts$/.test(f))!
    assert.isDefined(conversationsFile)
    assert.isDefined(files.find((f) => /_create_llm_cost_records_table\.ts$/.test(f)))
    const migration = readFileSync(join(migrationsDir, conversationsFile), 'utf-8')
    assert.include(migration, 'ai_conversations')
    assert.include(migration, 'ai_conversation_messages')
  })
})

test.group('configure package wiring', () => {
  test('the package entry re-exports configure', ({ assert }) => {
    assert.strictEqual(kit.configure, configure)
  })

  test('stubsRoot holds config/ai.stub that targets config/ai.ts', ({ assert }) => {
    const stub = join(stubsRoot, 'config/ai.stub')
    assert.isTrue(existsSync(stub))
    const source = readFileSync(stub, 'utf-8')
    assert.include(source, "app.configPath('ai.ts')")
    assert.include(source, 'defineConfig')
    // Task 2: approvals secret + conversations + @adonisjs/env; no hardcoded secret; no @adonisjs/core/services/env
    assert.include(source, 'approvals')
    assert.include(source, 'mode')
    assert.include(source, "'blocking'")
    assert.include(source, 'conversations')
    assert.include(source, "env.get('AI_APPROVAL_SECRET')")
    assert.include(source, '@adonisjs/env')
    assert.notInclude(source, '@adonisjs/core/services/env')
    assert.notInclude(source, 'app.env')
  })
})
