import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { sanitizeModelTestError } from '../src/models/test_model.js'

export default class AiTestCommand extends BaseCommand {
  static commandName = 'ai:test'
  static description = 'Test connectivity, latency, and generation with configured AI providers'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.string({ description: 'Specific provider to test (e.g. openai, anthropic, gemini, groq, ollama)' })
  declare provider?: string

  @flags.string({ description: 'Model to test with' })
  declare model?: string

  @flags.string({
    name: 'prompt',
    description: 'Test prompt to send',
    default: 'Respond with "PONG" and your model identity in 10 words or less.',
  })
  declare testPrompt: string

  async run() {
    const ai = await this.app.container.make('ai')
    this.ui.logger.info('🤖 Testing Adonis AI Provider Connectivity...\n')

    const config = ai.getConfig()
    const providersToTest = this.provider ? [this.provider] : Object.keys(config.providers)

    if (providersToTest.length === 0) {
      this.ui.logger.error('No AI providers configured in config/ai.ts!')
      return
    }

    const table = this.ui.table()
    table.head(['Provider', 'Model', 'Status', 'Latency', 'Circuit Breaker', 'Cost ($)'])

    for (const pName of providersToTest) {
      const pConfig = config.providers[pName]
      if (!pConfig) {
        this.ui.logger.error(`Provider "${pName}" not found in config!`)
        continue
      }

      const testModel = this.model ?? pConfig.defaultModel ?? 'default'
      const providerSecret =
        pConfig && 'apiKey' in pConfig && typeof (pConfig as { apiKey?: unknown }).apiKey === 'string'
          ? (pConfig as { apiKey?: string }).apiKey
          : undefined
      // `AiManager.testModel`: no circuit-breaker / cost-tracker side effects; secrets are redacted from safeMessage.
      const ref = this.model ? `${pName}/${this.model}` : pName

      try {
        const result = await ai.testModel(ref, {
          prompt: this.testPrompt || 'Respond with PONG and your model identity in 10 words or less.',
        })

        const stats = ai.getCircuitBreaker().getStats(`${pName}:${result.model}`)

        if (result.ok) {
          table.row([
            this.colors.cyan(pName),
            result.model,
            this.colors.green('✔ OK'),
            `${result.latencyMs}ms`,
            this.colors.green(stats.state.toUpperCase()),
            'N/A',
          ])
          this.ui.logger.info(`[${pName}] Output: "${(result.response ?? '').trim()}"`)
        } else {
          table.row([
            this.colors.cyan(pName),
            result.model || testModel,
            this.colors.red('✖ FAILED'),
            `${result.latencyMs}ms`,
            this.colors.red(stats.state.toUpperCase()),
            'N/A',
          ])
          // `safeMessage` already redacted by `sanitizeModelTestError`; re-apply with `extraSecrets`/`providerSecret`.
          this.ui.logger.error(`[${pName}] Error: ${sanitizeModelTestError(result.safeMessage ?? 'unknown error', [providerSecret])}`)
        }
      } catch (err: any) {
        const stats = ai.getCircuitBreaker().getStats(`${pName}:${testModel}`)
        table.row([
          this.colors.cyan(pName),
          testModel,
          this.colors.red('✖ FAILED'),
          `0ms`,
          this.colors.red(stats.state.toUpperCase()),
          'N/A',
        ])
        // `extraSecrets` / `providerSecret` masking on top of `AiManager.testModel`.
        this.ui.logger.error(
          `[${pName}] Error: ${sanitizeModelTestError(err instanceof Error ? err.message : String(err), [providerSecret])}`
        )
      }
    }

    this.ui.logger.log('')
    table.render()
    this.ui.logger.log('')

    const totalCost = ai.getCostTracker().getTotalCost()
    const totalTokens = ai.getCostTracker().getTotalTokens()
    this.ui.logger.info(`Total session cost: ${totalCost.toFixed(6)} | Tokens: ${totalTokens}`)
  }
}
