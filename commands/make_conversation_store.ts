import { BaseCommand, args } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { appendFile, readFile } from 'node:fs/promises'
import { stubsRoot } from '../stubs/main.js'
import { conversationStoreStub } from '../stubs/main.js'

const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9]*$/

/**
 * `make:conversation-store` — scaffold a `ConversationStore` implementation (`stubs/make/conversation_store.stub`)
 * via `codemods.makeUsingStub`.
 *
 * `BaseCommand`, `startApp: false`. Creates `app/ai/conversation_stores/<snake_case>_conversation_store.ts`.
 * The generated class implements `ConversationStore` (`adonis-ai-kit/conversations`); verify with
 * `conversationStoreContract` (`adonis-ai-kit/testing`). `durable` stores support `approvals.mode='resumable'`.
 * Never overwrites an existing file.
 */
export default class MakeConversationStoreCommand extends BaseCommand {
  static commandName = 'make:conversation-store'
  static description = 'Scaffold a ConversationStore implementation (see conversationStoreContract)'

  static options: CommandOptions = {
    startApp: false,
    staysAlive: false,
  }

  @args.string({ description: 'Name of the conversation store class (e.g. Redis, Drizzle, File)' })
  declare name: string

  async run(): Promise<void> {
    const rawName = String(this.name).replace(/ConversationStore$/i, '').replace(/Store$/i, '')
    if (!NAME_PATTERN.test(String(this.name)) || rawName === '') {
      this.logger.error(
        `Invalid name "${this.name}": use letters and digits only, starting with a letter (for example Redis)`
      )
      this.exitCode = 1
      return
    }

    const className = rawName.charAt(0).toUpperCase() + rawName.slice(1) + 'ConversationStore'
    const fileName = rawName.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase() + '_conversation_store.ts'

    const codemods = await this.createCodemods()
    const result = await codemods.makeUsingStub(stubsRoot, conversationStoreStub, {
      fileName,
      className,
    })

    if (result.status === 'skipped') {
      this.logger.error(`Conversation store file already exists: ${result.destination}`)
      return
    }

    const written = await readFile(result.destination, 'utf8')
    if (!written.endsWith('\n')) await appendFile(result.destination, '\n')
  }
}
