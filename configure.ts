import type Configure from '@adonisjs/core/commands/configure'
import { stubsRoot } from './stubs/main.js'

/**
 * Runs on `node ace add adonis-ai-kit` and `node ace configure adonis-ai-kit`:
 * registers the provider (`adonis-ai-kit/providers/ai_provider`) and the Ace commands (`adonis-ai-kit/commands`),
 * defines env variables + validations, and creates `config/ai.ts` (an existing file is kept).
 *
 * Env vars (`@adonisjs/env`, `Env.schema.string.optional()`):
 * - `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `AI_APPROVAL_SECRET`.
 * - `AI_APPROVAL_SECRET` is generated as 32 random bytes (base64) into `.env`, and `omitFromExample` keeps it out
 *   of `.env.example`. No secret is hardcoded in the stub; nothing secret is logged. No `app.env`.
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

  await codemods.makeUsingStub(stubsRoot, 'config/ai.stub', {})

  const publishMigration = await command.prompt.confirm(
    'Publish the conversations migration? (needs @adonisjs/lucid)',
    { default: false }
  )
  if (publishMigration) {
    await codemods.makeUsingStub(stubsRoot, 'migrations/create_ai_conversations_tables.stub', {})
  }
}
