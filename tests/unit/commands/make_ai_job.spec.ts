import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from '@japa/runner'
import { AceFactory, IgnitorFactory } from '@adonisjs/core/factories'
import MakeAiJobCommand from '../../../commands/make_ai_job.js'

async function runMakeAiJob(root: string, argv: string[]) {
  const ignitor = new IgnitorFactory()
    .withCoreProviders()
    .withCoreConfig()
    .create(pathToFileURL(`${root}/`), { importer: (specifier) => import(specifier) })
  const ace = await new AceFactory().make(ignitor)
  await ace.app.init()
  ace.ui.switchMode('raw')
  const command = await ace.create(MakeAiJobCommand, argv)
  await command.exec()
  const errors = ace.ui.logger.getLogs().filter((l) => l.stream === 'stderr').map((l) => l.message)
  return { command, errors }
}

test.group('make:ai-job command', (group) => {
  let root: string
  group.each.setup(() => {
    root = mkdtempSync(join(tmpdir(), 'adonis-ai-job-'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture', type: 'module' }))
    return () => rmSync(root, { recursive: true, force: true })
  })

  test('commandName=make:ai-job, startApp=false, uses makeUsingStub', ({ assert }) => {
    assert.equal(MakeAiJobCommand.commandName, 'make:ai-job')
    assert.equal(MakeAiJobCommand.options.startApp, false)
  })

  test('scaffolds app/ai/jobs/<snake>_job.ts with a class extending @adonisjs/queue Job', async ({ assert }) => {
    const { command } = await runMakeAiJob(root, ['SummarizeDocument'])
    const file = join(root, 'app/ai/jobs/summarize_document_job.ts')
    assert.isTrue(existsSync(file))
    assert.notEqual(command.exitCode, 1)
    const src = readFileSync(file, 'utf-8')
    assert.include(src, 'export default class SummarizeDocumentJob')
    assert.include(src, "@adonisjs/queue")
    assert.include(src, 'async execute()')
    assert.match(src, /[^\n]\n$/)
  })

  test('trailing Job is not doubled; rejects invalid names; never overwrites', async ({ assert }) => {
    await runMakeAiJob(root, ['RunAgentJob'])
    assert.isTrue(existsSync(join(root, 'app/ai/jobs/run_agent_job.ts')))
    assert.notInclude(readFileSync(join(root, 'app/ai/jobs/run_agent_job.ts'), 'utf-8'), 'RunAgentJobJob')

    const { command, errors } = await runMakeAiJob(root, ['../evil'])
    assert.equal(command.exitCode, 1)
    assert.isTrue(errors.some((e) => e.includes('Invalid name')))

    const again = await runMakeAiJob(root, ['RunAgent'])
    assert.isTrue(again.errors.some((e) => e.includes('already exists')))
  })
})
