import { existsSync } from 'node:fs'
import type Configure from '@adonisjs/core/commands/configure'
import type { Prompt } from '@poppinss/prompts'
import { stubsRoot, aiConfigStub, conversationsMigrationStub, llmCostRecordsMigrationStub } from './stubs/main.js'
import { AI_AGENT_CONFIGS_META_FILE, AI_AGENT_SKILLS_META_FILE, AI_CONFIG_META_FILE } from './src/adonis/hmr.js'

/** Optional `@adonisjs/queue`; only register commands when installed. Never register its app provider here. */
export const QUEUE_PACKAGE = '@adonisjs/queue'
/** `@adonisjs/queue` Ace commands (`make:job`, `queue:work`, `queue:scheduler:*`, `queue:migrate`, ...). */
export const QUEUE_COMMANDS = '@adonisjs/queue/commands'

/**
 * Runs on `node ace add adonis-ai-kit` and `node ace configure adonis-ai-kit`:
 * registers the provider (`adonis-ai-kit/providers/ai_provider`) and the Ace commands (`adonis-ai-kit/commands`),
 * defines env variables + validations, creates `config/ai.ts` (an existing file is kept), and registers
 * `./config/ai.ts` in `adonisrc.ts` `metaFiles` with `reloadServer: true` (AdonisJS HMR; idempotent).
 *
 * Env vars (`@adonisjs/env`, `Env.schema.string.optional()`):
 * - `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `AI_APPROVAL_SECRET`.
 * - `AI_APPROVAL_SECRET` is generated as 32 random bytes (base64) into `.env`, and `omitFromExample` keeps it out
 *   of `.env.example`. No secret is hardcoded in the stub; nothing secret is logged. No `app.env`.
 *
 * Prompting uses `@poppinss/prompts`. `@adonisjs/lucid` is optional; the conversations migration
 * (`conversationsMigrationStub`, `create_ai_conversations_tables`) is only published when confirmed, and
 * `node ace ai:migrate` (or `@adonisjs/lucid` `migration:run`) runs it. The `llm_cost_records` migration
 * (`llmCostRecordsMigrationStub`, `create_llm_cost_records_table`, for `LucidCostSink`) is scaffolded too, then
 * `@adonisjs/lucid` `migration:run` is invoked when available. `@adonisjs/lucid` `commands` remain app-owned.
 * `@adonisjs/queue` commands are registered only when the optional package is installed; no app queue provider is added.
 * Queue scheduler + `queue_jobs`/`queue_schedules` stubs ship for apps that want `@adonisjs/queue`.
 */
export async function configure(command: Configure): Promise<void> {
  const codemods = await command.createCodemods()
  const queueCommandsAvailable = await canImport(QUEUE_PACKAGE)

  await codemods.updateRcFile((rcFile) => {
    rcFile.addProvider('adonis-ai-kit/providers/ai_provider')
    rcFile.addCommand('adonis-ai-kit/commands')
    // Additive optional wiring only: app registers `@adonisjs/queue` provider; kit never does. No hard require.
    if (queueCommandsAvailable) rcFile.addCommand(QUEUE_COMMANDS)
    // AdonisJS HMR watches `app.rcFile.metaFiles`: editing `config/ai.ts` reloads the dev server.
    // `addMetaFile` is idempotent and keeps an existing pattern untouched. The kit never calls `node:fs.watch`.
    rcFile.addMetaFile(AI_CONFIG_META_FILE, true)
    // AgentLoader defaults to these directories; only register them when the app has them.
    if (existsSync(command.app.makePath('resources/agent-configs'))) rcFile.addMetaFile(AI_AGENT_CONFIGS_META_FILE, true)
    if (existsSync(command.app.makePath('resources/agent-skills'))) rcFile.addMetaFile(AI_AGENT_SKILLS_META_FILE, true)
  })

  const { randomBytes } = await import('node:crypto')
  await codemods.defineEnvVariables(
    { OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', AI_APPROVAL_SECRET: randomBytes(32).toString('base64') },
    { omitFromExample: ['AI_APPROVAL_SECRET'] }
  )
  await codemods.defineEnvValidations({
    leadingComment: 'adonis-ai-kit',
    variables: {
      OPENAI_API_KEY: 'Env.schema.string.optional()',
      ANTHROPIC_API_KEY: 'Env.schema.string.optional()',
      AI_APPROVAL_SECRET: 'Env.schema.string.optional()',
    },
  })

  await codemods.makeUsingStub(stubsRoot, aiConfigStub, {})

  // `@poppinss/prompts` confirm; `@adonisjs/lucid` optional.
  const prompt = command.prompt as Prompt
  const publishMigration = await prompt.confirm('Publish the conversations migration? (needs @adonisjs/lucid)', {
    default: false,
  })
  if (publishMigration) {
    // Conversations migration.
    const result = await codemods.makeUsingStub(stubsRoot, conversationsMigrationStub, {})
    if (result.status !== 'skipped') {
      command.logger.info('Published conversations migration. Run `node ace ai:migrate` or `node ace migration:run`.')
    }
    // `llm_cost_records` migration for `LucidCostSink`; scaffold via `llmCostRecordsMigrationStub`.
    const cost = await codemods.makeUsingStub(stubsRoot, llmCostRecordsMigrationStub, {})
    if (cost.status !== 'skipped') {
      command.logger.info('Published `llm_cost_records` migration (`LucidCostSink`). Run `node ace migration:run`.')
    }
    // Invoke/advise AdonisJS `@adonisjs/lucid` `migration:run`. No own migration runner.
    await runLucidMigrationRun(command)
  }
}

/** AdonisJS `@adonisjs/lucid` `migration:run`. */
export const LUCID_MIGRATION_RUN_COMMAND = 'migration:run'

/** Lazy optional-package check; never hard-requires `@adonisjs/queue`. */
async function canImport(packageName: string): Promise<boolean> {
  try {
    await import(packageName)
    return true
  } catch {
    return false
  }
}

/**
 * Invoke `@adonisjs/lucid` `migration:run` if registered; otherwise advise `node ace migration:run`.
 * `@adonisjs/lucid` optional; never implements its own migration runner; never throws.
 */
async function runLucidMigrationRun(command: Configure): Promise<void> {
  const kernel = (command as { kernel?: { hasCommand?: (n: string) => boolean; exec?: (n: string, args?: unknown[]) => unknown } }).kernel
  try {
    if (typeof kernel?.hasCommand === 'function' && !kernel.hasCommand(LUCID_MIGRATION_RUN_COMMAND)) {
      command.logger.info(`Run AdonisJS Lucid migrations: \`node ace ${LUCID_MIGRATION_RUN_COMMAND}\`. Register \`@adonisjs/lucid/commands\`.`)
      return
    }
    if (typeof kernel?.exec === 'function') {
      await kernel.exec(LUCID_MIGRATION_RUN_COMMAND, [])
      return
    }
  } catch {
    // optional @adonisjs/lucid / migration not runnable here; fall through to advice
  }
  command.logger.info(`Run AdonisJS Lucid migrations: \`node ace ${LUCID_MIGRATION_RUN_COMMAND}\`. Register \`@adonisjs/lucid/commands\`.`)
}
