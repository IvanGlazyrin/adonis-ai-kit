import app from '@adonisjs/core/services/app'
import type { AiManager } from '../src/ai_manager.js'

// `@adonisjs/core/services/app` is undefined outside a booted AdonisJS app. Fail with an actionable message
// instead of "Cannot read properties of undefined (reading 'booted')".
if (!app) {
  throw new Error(
    'adonis-ai-kit/services/main can only be imported inside a running AdonisJS application. Use adonis-ai-kit/core in workers, scripts and tests that do not boot AdonisJS.'
  )
}

let ai: AiManager
await app.booted(async () => {
  ai = await app.container.make('ai')
})

export { ai as default }
