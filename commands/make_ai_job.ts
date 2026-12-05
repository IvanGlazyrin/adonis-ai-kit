import { BaseCommand, args } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { appendFile, readFile } from 'node:fs/promises'
import { stubsRoot } from '../stubs/main.js'
import { aiJobStub } from '../stubs/main.js'

const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9]*$/

/**
 * `make:ai-job` — scaffold an AI job class (`stubs/make/ai_job.stub`) via `codemods.makeUsingStub`.
 *
 * `BaseCommand`, `startApp: false`. Creates `app/ai/jobs/<snake_case>_job.ts`.
 * `@adonisjs/queue` is an optional peer; `make:ai-job` does NOT shadow `@adonisjs/queue` `make:job` (register
 * `@adonisjs/queue/commands` for that). The generated class extends `@adonisjs/queue` `Job`; install
 * `@adonisjs/queue` to use it. Never overwrites an existing file.
 */
export default class MakeAiJobCommand extends BaseCommand {
  static commandName = 'make:ai-job'
  static description = 'Scaffold an AI job class for @adonisjs/queue (optional peer; does not shadow make:job)'

  static options: CommandOptions = {
    startApp: false,
    staysAlive: false,
  }

  @args.string({ description: 'Name of the AI job class (e.g. SummarizeDocument, RunAgent)' })
  declare name: string

  async run(): Promise<void> {
    const rawName = String(this.name).replace(/Job$/i, '')
    if (!NAME_PATTERN.test(String(this.name)) || rawName === '') {
      this.logger.error(
        `Invalid name "${this.name}": use letters and digits only, starting with a letter (for example SummarizeDocument)`
      )
      this.exitCode = 1
      return
    }

    const className = rawName.charAt(0).toUpperCase() + rawName.slice(1) + 'Job'
    const fileName = rawName.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase() + '_job.ts'
    const jobName = `${rawName.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()}-job`

    const codemods = await this.createCodemods()
    const result = await codemods.makeUsingStub(stubsRoot, aiJobStub, {
      fileName,
      className,
      jobName,
    })

    if (result.status === 'skipped') {
      this.logger.error(`AI job file already exists: ${result.destination}`)
      return
    }

    // The stub engine trims its output; source files end with exactly one newline.
    const written = await readFile(result.destination, 'utf8')
    if (!written.endsWith('\n')) await appendFile(result.destination, '\n')

    // Optional peer hint; `@adonisjs/queue` `make:job` remains available.
    this.logger.info(
      'Created AI job. Requires optional `@adonisjs/queue`; register `@adonisjs/queue/commands`. ' +
        'Use `@adonisjs/queue` `make:job` for a plain (non-AI) job.'
    )
  }
}
