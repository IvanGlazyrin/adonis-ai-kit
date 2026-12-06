import type Configure from '@adonisjs/core/commands/configure'
import type { Prompt } from '@poppinss/prompts'
import { stubsRoot, aiConfigStub, conversationsMigrationStub, llmCostRecordsMigrationStub } from './stubs/main.js'

/**
 * Runs on `node ace add adonis-ai-kit` and `node ace configure adonis-ai-kit`:
 * registers the provider (`adonis-ai-kit/providers/ai_provider`) and the Ace commands (`adonis-ai-kit/commands`),
 * defines env variables + validations, and creates `config/ai.ts` (an existing file is kept).
 *
 * Env vars (`@adonisjs/env`, `Env.schema.string.optional()`):
 * - `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `AI_APPROVAL_SECRET`.
 * - `AI_APPROVAL_SECRET` is generated as 32 random bytes (base64) into `.env`, and `omitFromExample` keeps it out
 *   of `.env.example`. No secret is hardcoded in the stub; nothing secret is logged. No `app.env`.
 *
 * Prompting uses `@poppinss/prompts`. `@adonisjs/lucid` is optional; the conversations migration
 * (`conversationsMigrationStub`, `create_ai_conversations_tables`) is only published when confirmed, and
 * `node ace ai:migrate` (or `@adonisjs/lucid` `migration:run`) runs it. The `llm_cost_records` migration
 * (`llmCostRecordsMigrationStub`, `create_llm_cost_records_table`, for `LucidCostSink`) is available in
 * `stubs/migrations/`. `@adonisjs/queue` `commands` / `@adonisjs/lucid` `commands` remain app-owned.
 */
export async function configure(command: Configure): Promise<void> {
  const codemods = await command.createCodemods()

  await codemods.updateRcFile((rcFile) => {
    rcFile.addProvider('adonis-ai-kit/providers/ai_provider')
    rcFile.addCommand('adonis-ai-kit/commands')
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
    const result = await codemods.makeUsingStub(stubsRoot, conversationsMigrationStub, {})
    if (result.status !== 'skipped') {
      command.logger.info('Published conversations migration. Run `node ace ai:migrate` or `node ace migration:run`.')
    }
    // `llm_cost_records` migration for `LucidCostSink`; published separately via `llmCostRecordsMigrationStub`.
    command.logger.info(
      `Optional LucidCostSink migration available: ${llmCostRecordsMigrationStub} (\`node ace migration:run\`).`
    )
  }
}
