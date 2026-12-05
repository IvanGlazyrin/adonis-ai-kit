import { BaseCommand, args } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { appendFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { stubsRoot } from '../stubs/main.js'

/** Event names: letters, digits, `_ . : -`. The `ai:` prefix is added if missing. Nothing that can leave a string literal. */
const EVENT_NAME_PATTERN = /^[A-Za-z0-9_.:-]+$/

/** The appended snippet stub. */
export const aiEventStub = 'make/ai_event.stub'
/** The `start/events.ts` stub. */
export const startEventsStub = 'start/events.stub'

export default class MakeAiEventCommand extends BaseCommand {
  static commandName = 'make:ai-event'
  static description = 'Scaffold start/events.ts (if missing) and append emitter.on("ai:…", …) for an AI event'

  static options: CommandOptions = {
    startApp: false,
    staysAlive: false,
  }

  @args.string({ description: 'AI event name (e.g. call:completed, agent:finished, approval:pending)' })
  declare name: string

  async run() {
    const event = normalizeEventName(this.name)
    if (event === null) {
      this.logger.error(`Invalid name "${this.name}": use letters, digits and _ . : - only`)
      this.exitCode = 1
      return
    }

    const codemods = await this.createCodemods()
    // Create `start/events.ts` if missing; never overwrite an existing one.
    const generated = await codemods.makeUsingStub(stubsRoot, startEventsStub, {})
    const destination = generated.destination

    const snippet = (await readFile(join(stubsRoot, aiEventStub), 'utf8')).replace(/\{\{\s*event\s*\}\}/g, event)
    // Separate from any existing content; keep exactly one trailing newline.
    const existing = await readFile(destination, 'utf8').catch(() => '')
    const needsLeadingNewline = existing.length > 0 && !existing.endsWith('\n')
    await appendFile(destination, `${needsLeadingNewline ? '\n' : ''}${snippet.replace(/^\n+/, '')}`)
  }
}

/** `ai:`-prefixed event name, or `null` when it cannot be written into a string literal safely. */
function normalizeEventName(raw: string): string | null {
  const name = String(raw).trim()
  if (name === '' || !EVENT_NAME_PATTERN.test(name)) return null
  return name.startsWith('ai:') ? name : `ai:${name}`
}
