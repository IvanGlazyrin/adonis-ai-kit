import { test } from '@japa/runner'

test.group('commands main', () => {
  test('commands main includes existing + new', async ({ assert }) => {
    const { getMetaData } = await import('../../../commands/main.js')
    const names = (await getMetaData()).map((c) => c.commandName)
    assert.includeMembers(names, [
      'ai:test',
      'make:ai-agent',
      'ai:sync-catalog',
      'ai:migrate',
      'make:ai-job',
      'make:ai-event',
      'make:conversation-store',
    ])
  })

  test('getMetaData caches and getCommand resolves registered commands', async ({ assert }) => {
    const commands = await import('../../../commands/main.js')
    const first = await commands.getMetaData()
    const second = await commands.getMetaData()
    assert.strictEqual(first, second)
    const resolved = await commands.getCommand({ commandName: 'ai:migrate' })
    assert.equal(resolved?.commandName, 'ai:migrate')
    assert.isNull(await commands.getCommand({ commandName: 'nope' }))
  })
})
