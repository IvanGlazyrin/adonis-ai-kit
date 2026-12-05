import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from '@japa/runner'
import { AceFactory, IgnitorFactory } from '@adonisjs/core/factories'
import AiMigrateCommand from '../../../commands/ai_migrate.js'

const ADONISRC = `import { defineConfig } from '@adonisjs/core/app'

export default defineConfig({
  commands: [() => import('@adonisjs/core/commands')],
  providers: [() => import('@adonisjs/core/providers/app_provider')],
})
`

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

test.group('ai:migrate command', (group) => {
  let root: string
  group.each.setup(() => {
    root = mkdtempSync(join(tmpdir(), 'adonis-ai-migrate-'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture', type: 'module' }))
    writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module: 'NodeNext' } }))
    writeFileSync(join(root, 'adonisrc.ts'), ADONISRC)
    return () => rmSync(root, { recursive: true, force: true })
  })

  test('commandName=ai:migrate, BaseCommand, startApp=true', ({ assert }) => {
    assert.equal(AiMigrateCommand.commandName, 'ai:migrate')
    assert.equal(AiMigrateCommand.options.startApp, true)
  })

  test('scaffolds create_ai_conversations_tables migration and advises migration:run', async ({ assert }) => {
    const ace = await makeAce(root)
    const command = await ace.create(AiMigrateCommand, [])
    await command.exec()

    const migrationsDir = join(root, 'database/migrations')
    assert.isTrue(existsSync(migrationsDir))
    const files = readdirSync(migrationsDir)
    assert.isTrue(files.some((f) => f.endsWith('_create_ai_conversations_tables.ts')), files.join(','))

    const logs = ace.ui.logger.getLogs().map((l) => l.message).join('\n')
    assert.include(logs, 'migration:run')
  })

  test('does not scaffold a second conversations migration when one already exists', async ({ assert }) => {
    const migrationsDir = join(root, 'database/migrations')
    mkdirSync(migrationsDir, { recursive: true })
    writeFileSync(join(migrationsDir, '1_create_ai_conversations_tables.ts'), '// existing')

    const ace = await makeAce(root)
    const command = await ace.create(AiMigrateCommand, [])
    await command.exec()

    const files = readdirSync(migrationsDir).filter((f) => f.includes('create_ai_conversations_tables'))
    assert.lengthOf(files, 1)
  })

  test('clear message and exit 1 when @adonisjs/lucid is missing; no own migration runner', async ({ assert }) => {
    const ace = await makeAce(root)

    class NoLucid extends AiMigrateCommand {
      protected async loadLucid(): Promise<unknown | null> {
        return null
      }
    }

    const command = await ace.create(NoLucid, [])
    await command.exec()

    assert.equal(command.exitCode, 1)
    const logs = ace.ui.logger.getLogs().filter((l) => l.stream === 'stderr').map((l) => l.message).join('\n')
    assert.include(logs, '@adonisjs/lucid')
    // nothing scaffolded when lucid missing
    assert.isFalse(existsSync(join(root, 'database/migrations')))
  })

  test('invokes Adonis migration:run when registered (does not implement its own runner)', async ({ assert }) => {
    const ace = await makeAce(root)
    let execed: string | null = null
    const kernel = ace as unknown as {
      hasCommand: (n: string) => boolean
      exec: (n: string, argv: string[]) => Promise<unknown>
    }
    const origHas = kernel.hasCommand.bind(kernel)
    kernel.hasCommand = (n: string) => (n === 'migration:run' ? true : origHas(n))
    const origExec = kernel.exec.bind(kernel)
    kernel.exec = async (n: string, argv: string[]) => {
      execed = n
      return origExec(n, argv)
    }

    const command = await ace.create(AiMigrateCommand, [])
    // override migration:run to a no-op so no DB is needed
    const origExec2 = kernel.exec
    kernel.exec = async (n: string, argv: string[]) => {
      execed = n
      if (n === 'migration:run') return
      return origExec2(n, argv)
    }

    await command.exec()
    assert.equal(execed, 'migration:run')
  })
})
