import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from '@japa/runner'
import { AceFactory, IgnitorFactory } from '@adonisjs/core/factories'
import MakeConversationStoreCommand from '../../../commands/make_conversation_store.js'

async function runMakeConversationStore(root: string, argv: string[]) {
  const ignitor = new IgnitorFactory()
    .withCoreProviders()
    .withCoreConfig()
    .create(pathToFileURL(`${root}/`), { importer: (specifier) => import(specifier) })
  const ace = await new AceFactory().make(ignitor)
  await ace.app.init()
  ace.ui.switchMode('raw')
  const command = await ace.create(MakeConversationStoreCommand, argv)
  await command.exec()
  const errors = ace.ui.logger.getLogs().filter((l) => l.stream === 'stderr').map((l) => l.message)
  return { command, errors }
}

test.group('make:conversation-store command', (group) => {
  let root: string
  group.each.setup(() => {
    root = mkdtempSync(join(tmpdir(), 'adonis-conv-store-'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture', type: 'module' }))
    return () => rmSync(root, { recursive: true, force: true })
  })

  test('commandName=make:conversation-store, startApp=false, uses makeUsingStub', ({ assert }) => {
    assert.equal(MakeConversationStoreCommand.commandName, 'make:conversation-store')
    assert.equal(MakeConversationStoreCommand.options.startApp, false)
  })

  test('scaffolds a ConversationStore implementation compatible with conversationStoreContract', async ({ assert }) => {
    const { command } = await runMakeConversationStore(root, ['Redis'])
    const file = join(root, 'app/ai/conversation_stores/redis_conversation_store.ts')
    assert.isTrue(existsSync(file))
    assert.notEqual(command.exitCode, 1)
    const src = readFileSync(file, 'utf-8')
    assert.include(src, 'implements ConversationStore')
    assert.include(src, 'adonis-ai-kit/conversations')
    assert.include(src, 'conversationStoreContract')
    assert.include(src, 'ConversationConflictError')
    assert.include(src, 'readonly durable')
    assert.include(src, 'async append(')
    assert.include(src, 'async load(')
    assert.include(src, 'async list(')
    assert.include(src, 'async delete(')
    assert.include(src, 'async create(')
    assert.match(src, /[^\n]\n$/)
  })

  test('rejects invalid names; never overwrites', async ({ assert }) => {
    const { command, errors } = await runMakeConversationStore(root, ['../x'])
    assert.equal(command.exitCode, 1)
    assert.isTrue(errors.some((e) => e.includes('Invalid name')))

    await runMakeConversationStore(root, ['File'])
    const file = join(root, 'app/ai/conversation_stores/file_conversation_store.ts')
    assert.isTrue(existsSync(file))
    const again = await runMakeConversationStore(root, ['File'])
    assert.isTrue(again.errors.some((e) => e.includes('already exists')))
  })
})
