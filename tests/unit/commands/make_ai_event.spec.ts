import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from '@japa/runner'
import { AceFactory, IgnitorFactory } from '@adonisjs/core/factories'
import MakeAiEventCommand from '../../../commands/make_ai_event.js'

async function runMakeAiEvent(root: string, argv: string[]) {
  const ignitor = new IgnitorFactory()
    .withCoreProviders()
    .withCoreConfig()
    .create(pathToFileURL(`${root}/`), { importer: (specifier) => import(specifier) })
  const ace = await new AceFactory().make(ignitor)
  await ace.app.init()
  ace.ui.switchMode('raw')
  const command = await ace.create(MakeAiEventCommand, argv)
  await command.exec()
  const errors = ace.ui.logger
    .getLogs()
    .filter((log) => log.stream === 'stderr')
    .map((log) => log.message)
  return { command, errors }
}

const eventsFile = (root: string) => join(root, 'start/events.ts')

test.group('make:ai-event command', (group) => {
  let root: string

  group.each.setup(() => {
    root = mkdtempSync(join(tmpdir(), 'adonis-ai-event-'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture', type: 'module' }))
    return () => rmSync(root, { recursive: true, force: true })
  })

  test('creates start/events.ts and appends emitter.on("ai:…", …)', async ({ assert }) => {
    const { command } = await runMakeAiEvent(root, ['call:completed'])

    assert.notEqual(command.exitCode, 1)
    const file = eventsFile(root)
    assert.isTrue(existsSync(file))
    const source = readFileSync(file, 'utf-8')
    assert.include(source, "import emitter from '@adonisjs/core/services/emitter'")
    assert.include(source, "emitter.on('ai:call:completed'")
  })

  test('adds the ai: prefix when missing and does not double it', async ({ assert }) => {
    await runMakeAiEvent(root, ['agent:finished'])
    await runMakeAiEvent(root, ['ai:approval:pending'])

    const source = readFileSync(eventsFile(root), 'utf-8')
    assert.include(source, "emitter.on('ai:agent:finished'")
    assert.include(source, "emitter.on('ai:approval:pending'")
    assert.notInclude(source, 'ai:ai:')
  })

  test('appends to an existing start/events.ts without overwriting it', async ({ assert }) => {
    mkdirSync(join(root, 'start'), { recursive: true })
    writeFileSync(eventsFile(root), "import emitter from '@adonisjs/core/services/emitter'\n\nemitter.on('app:ready', () => {})\n")

    await runMakeAiEvent(root, ['cost'])

    const source = readFileSync(eventsFile(root), 'utf-8')
    assert.include(source, "emitter.on('app:ready'")
    assert.include(source, "emitter.on('ai:cost'")
  })

  test('rejects a name that cannot be written into a string literal', async ({ assert }) => {
    const { command, errors } = await runMakeAiEvent(root, ["x'; process.exit(1); '"])

    assert.equal(command.exitCode, 1)
    assert.isTrue(errors.some((e) => e.includes('Invalid name')))
    assert.isFalse(existsSync(join(root, 'start')))
  })
})
