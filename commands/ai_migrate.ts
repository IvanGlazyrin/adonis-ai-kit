import { readdir } from 'node:fs/promises'
import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { stubsRoot } from '../stubs/main.js'
import { conversationsMigrationStub } from '../stubs/main.js'

/** The migration file suffix produced by `stubs/migrations/create_ai_conversations_tables.stub`. */
const CONVERSATIONS_MIGRATION_SUFFIX = 'create_ai_conversations_tables'
/** AdonisJS Lucid migration command this scaffolds for. NOT re-implemented here. */
const LUCID_MIGRATION_RUN_COMMAND = 'migration:run'

/**
 * `ai:migrate` — scaffold the kit's conversations migration, then run AdonisJS Lucid migrations.
 *
 * `BaseCommand`, `commandName='ai:migrate'`, `startApp: true`. Lazy `@adonisjs/lucid` (optional peer): when it is
 * not installed, exits with a clear message. Scaffolds `stubs/migrations/create_ai_conversations_tables.stub`
 * into `app.migrationsPath(...)` only when no such migration exists. Then instructs/invokes AdonisJS Lucid
 * `migration:run` (register `@adonisjs/lucid/commands`). NO own migration runner.
 */
export default class AiMigrateCommand extends BaseCommand {
  static commandName = 'ai:migrate'
  static description = 'Scaffold the AI conversations migration and run AdonisJS Lucid migrations'

  static options: CommandOptions = {
    startApp: true,
  }

  async run(): Promise<void> {
    // Lazy optional peer: `@adonisjs/lucid`. No hard dependency.
    const lucid = await this.loadLucid()
    if (!lucid) {
      this.logger.error(
        '@adonisjs/lucid is not installed. `ai:migrate` needs AdonisJS Lucid. ' +
          'Install it (`npm install @adonisjs/lucid`) and register `@adonisjs/lucid/commands`, then re-run `node ace ai:migrate`. ' +
          `It scaffolds the conversations migration and runs AdonisJS \`${LUCID_MIGRATION_RUN_COMMAND}\`.`
      )
      this.exitCode = 1
      return
    }

    // Scaffold `migrations/create_ai_conversations_tables.stub` if missing.
    const scaffolded = await this.scaffoldConversationsMigration()
    if (scaffolded) {
      this.logger.info(`Created conversations migration: ${scaffolded}`)
    } else {
      this.logger.info('Conversations migration already present; skipping scaffold.')
    }

    // Invoke / advise AdonisJS Lucid `migration:run`. No own migration runner.
    const ran = await this.runLucidMigrations()
    if (!ran) {
      this.logger.info(
        `Run AdonisJS Lucid migrations: \`node ace ${LUCID_MIGRATION_RUN_COMMAND}\`. ` +
          'Register `@adonisjs/lucid/commands` in `adonisrc.ts`. (`ai:migrate` does not run its own migration runner.)'
      )
    }
  }

  /** Lazy `@adonisjs/lucid` import. `null` when the optional package is not installed. Overridable in tests. */
  protected async loadLucid(): Promise<unknown | null> {
    try {
      // Lazy optional peer; no top-level import. Not a hard dependency.
      return await import('@adonisjs/lucid')
    } catch {
      return null
    }
  }

  /** `app.migrationsPath()`. */
  protected migrationsPath(): string {
    const app = this.app as { migrationsPath?: (...p: string[]) => string; makePath?: (...p: string[]) => string }
    if (typeof app.migrationsPath === 'function') return app.migrationsPath()
    if (typeof app.makePath === 'function') return app.makePath('database', 'migrations')
    return 'database/migrations'
  }

  /** `true` when a `*create_ai_conversations_tables*` migration already exists in `app.migrationsPath()`. */
  protected async hasExistingConversationsMigration(): Promise<boolean> {
    try {
      const files = await readdir(this.migrationsPath())
      return files.some((f) => f.includes(CONVERSATIONS_MIGRATION_SUFFIX) && f.endsWith('.ts'))
    } catch {
      return false
    }
  }

  /** Render `stubs/migrations/create_ai_conversations_tables.stub`. Returns destination or `null` when skipped. */
  protected async scaffoldConversationsMigration(): Promise<string | null> {
    if (await this.hasExistingConversationsMigration()) return null
    const codemods = await this.createCodemods()
    const result = await codemods.makeUsingStub(stubsRoot, conversationsMigrationStub, {})
    if (result.status === 'skipped') return null
    return result.destination
  }

  /** Invoke AdonisJS `migration:run` if registered. `true` when it ran (and did not throw). Never implements a runner. */
  protected async runLucidMigrations(): Promise<boolean> {
    const kernel = this.kernel as {
      hasCommand?: (name: string) => boolean
      exec?: (name: string, argv: string[]) => Promise<unknown>
    }
    if (typeof kernel?.hasCommand === 'function' && !kernel.hasCommand(LUCID_MIGRATION_RUN_COMMAND)) return false
    if (typeof kernel?.exec !== 'function') return false
    try {
      await kernel.exec(LUCID_MIGRATION_RUN_COMMAND, [])
      return true
    } catch (err) {
      this.logger.error(
        `AdonisJS \`${LUCID_MIGRATION_RUN_COMMAND}\` failed: ${err instanceof Error ? err.message : String(err)}`
      )
      return false
    }
  }
}
