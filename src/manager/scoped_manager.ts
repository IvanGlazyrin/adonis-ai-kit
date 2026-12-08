import type { z } from 'zod'
import type { AgentLoader, AgentPromptConfig } from '../agents/loader.js'
import { AgentRunner, type AgentRunnerOptions } from '../agents/agent_runner.js'
import type { CostTracker } from '../budget/cost_tracker.js'
import type { ModelCatalogEntry } from '../catalog/models_dev.js'
import type { ModelsDevSource } from '../catalog/source.js'
import type { CircuitBreaker } from '../circuit_breaker.js'
import type { Conversations } from '../conversations/conversations.js'
import type { ConversationCallOptions } from '../conversations/types.js'
import { AiException } from '../errors.js'
import type { AiEvent, AiObserver } from '../events/types.js'
import type { ConfirmationService } from '../guard/confirmation.js'
import type { ToolRegistry } from '../guard/registry.js'
import type { McpTools } from '../mcp/mcp_tools.js'
import type { FallbackEvent, ModelTestResult, ModelTestTarget, ResolvedModel, TestModelOptions } from '../models/index.js'
import type {
  AiConfig,
  AiDefaults,
  AiDriver,
  GenerateObjectOptions,
  GenerateObjectResult,
  GenerateTextOptions,
  GenerateTextResult,
  StreamTextOptions,
  StreamTextResult,
} from '../types.js'
import { createChatBuilder, type ChatBuilder } from './chat_builder.js'

/** Root manager contract required by `ScopedAiManager`. */
export interface RootAiManager {
  getConfig(): AiConfig
  getCircuitBreaker(): CircuitBreaker
  getCostTracker(): CostTracker
  getObserver?(): AiObserver | undefined
  getToolRegistry(): ToolRegistry
  getConfirmationService(): ConfirmationService
  getCatalog(): ModelsDevSource
  getAgentLoader(): AgentLoader
  readonly mcp: McpTools
  readonly conversations: Conversations
  loadAgents(configsDir?: string, skillsDir?: string): Promise<Record<string, AgentPromptConfig>>
  resolveModel(
    modelRef: string,
    defaultProvider?: string
  ): Promise<{ providerId: string; modelId: string; entry?: ModelCatalogEntry }>
  use(name?: string): Promise<AiDriver>
  driver(name?: string): Promise<AiDriver>
  shutdown(): Promise<void>
  testModel(
    target: ResolvedModel | ModelTestTarget | string,
    options?: Omit<TestModelOptions, 'factory' | 'resolver'>
  ): Promise<ModelTestResult>
  generateText<T>(
    options: GenerateTextOptions<T> & { schema: z.ZodType<T>; approvals?: 'blocking' }
  ): Promise<GenerateTextResult<T> & { output: T }>
  generateText<T>(options: GenerateTextOptions<T> & { schema: z.ZodType<T> }): Promise<GenerateTextResult<T>>
  generateText(options: GenerateTextOptions): Promise<GenerateTextResult>
  streamText<T>(
    options: StreamTextOptions<T> & { schema: z.ZodType<T>; approvals?: 'blocking' }
  ): Promise<
    StreamTextResult<T> & {
      output: Promise<T>
      consume(): Promise<GenerateTextResult<T> & { output: T }>
    }
  >
  streamText<T>(options: StreamTextOptions<T> & { schema: z.ZodType<T> }): Promise<StreamTextResult<T>>
  streamText(options: StreamTextOptions): Promise<StreamTextResult>
  generateObject<T>(options: GenerateObjectOptions<T>): Promise<GenerateObjectResult<T>>
}

export function composeEventHandlers(
  first?: (event: AiEvent) => void | Promise<void>,
  second?: (event: AiEvent) => void | Promise<void>
): ((event: AiEvent) => void | Promise<void>) | undefined {
  if (!first) return second
  if (!second) return first
  return async (event: AiEvent) => {
    let firstErr: unknown
    let hasFirstErr = false
    try {
      await first(event)
    } catch (err) {
      firstErr = err
      hasFirstErr = true
    }
    await second(event)
    if (hasFirstErr) throw firstErr
  }
}

export function composeFallbackHandlers(
  first?: (event: FallbackEvent) => unknown,
  second?: (event: FallbackEvent) => unknown
): ((event: FallbackEvent) => unknown) | undefined {
  if (!first) return second
  if (!second) return first
  return (event: FallbackEvent) => {
    let firstErr: unknown
    let hasFirstErr = false
    try {
      first(event)
    } catch (err) {
      firstErr = err
      hasFirstErr = true
    }
    const result = second(event)
    if (hasFirstErr) throw firstErr
    return result
  }
}

export function combineSignals(first?: AbortSignal, second?: AbortSignal): AbortSignal | undefined {
  if (!first) return second
  if (!second) return first
  return AbortSignal.any([first, second])
}

/** Merges two partial conversation defaults; the override wins per field (`id`, `owner`, `prepareHistory`). */
export function mergeConversationDefaults(
  base: Partial<ConversationCallOptions> | undefined,
  override: Partial<ConversationCallOptions> | undefined
): Partial<ConversationCallOptions> | undefined {
  if (!base && !override) return undefined
  return { ...base, ...override }
}

/**
 * Narrows a merged conversation default to a callable conversation.
 *
 * - No `id`: an owner-only default is not a conversation, so it is dropped (`undefined`). The owner stays in
 *   `ScopedAiManager.getDefaults()` and is attached once a call supplies `conversation.id`.
 * - `id` without `owner`: invalid; throws `E_AI_INVALID_ARGUMENT` here instead of failing later inside
 *   `Conversations`, which requires a non-blank owner.
 */
export function forwardableConversation(
  conversation: Partial<ConversationCallOptions> | undefined
): ConversationCallOptions | undefined {
  if (!conversation?.id) return undefined
  const { id, owner } = conversation
  if (typeof owner !== 'string' || owner.trim() === '') {
    throw new AiException('conversation.owner is required when conversation.id is set', 'E_AI_INVALID_ARGUMENT')
  }
  return { ...conversation, id, owner }
}

/** Merges outer `AiDefaults` with inner overrides or call options. */
export function mergeAiDefaults<T extends AiDefaults>(base: AiDefaults, override: T): T {
  const hasOverrideModels = override.models !== undefined
  const hasOverrideTarget = override.provider !== undefined || override.model !== undefined
  const models = hasOverrideModels ? override.models : hasOverrideTarget ? undefined : base.models
  const provider = hasOverrideModels && override.provider === undefined ? undefined : (override.provider ?? base.provider)
  const model = hasOverrideModels && override.model === undefined ? undefined : (override.model ?? base.model)

  const metadata =
    base.metadata || override.metadata ? { ...base.metadata, ...override.metadata } : undefined
  const providerOptions =
    base.providerOptions || override.providerOptions
      ? { ...base.providerOptions, ...override.providerOptions }
      : undefined
  // A scoped owner (`conversation.owner`) must survive a call that only supplies `conversation.id`, and an explicit
  // call owner must win. The id itself is required by the call, not by the scoped default.
  const conversation = mergeConversationDefaults(base.conversation, override.conversation)

  return {
    ...base,
    ...override,
    models,
    provider,
    model,
    metadata,
    providerOptions,
    conversation,
    onEvent: composeEventHandlers(base.onEvent, override.onEvent),
    onFallback: composeFallbackHandlers(base.onFallback, override.onFallback),
    abortSignal: combineSignals(base.abortSignal, override.abortSignal),
  }
}

/**
 * Lightweight scoped view of an `AiManager` with bound default call options (such as a user's
 * model chain, budget, conversation, or event observer). Shares all underlying manager state
 * (circuit breaker, cost tracker, tool registry, catalog, and drivers).
 */
export class ScopedAiManager {
  constructor(
    private readonly root: RootAiManager,
    private readonly defaults: AiDefaults
  ) {}

  getDefaults(): AiDefaults {
    return this.defaults
  }

  /** Returns a new scoped manager layering additional defaults on top of this scope. */
  withDefaults(defaults: AiDefaults): ScopedAiManager {
    return new ScopedAiManager(this.root, mergeAiDefaults(this.defaults, defaults))
  }

  getConfig(): AiConfig {
    return this.root.getConfig()
  }

  getCircuitBreaker(): CircuitBreaker {
    return this.root.getCircuitBreaker()
  }

  getCostTracker(): CostTracker {
    return this.root.getCostTracker()
  }

  getObserver(): AiObserver | undefined {
    return this.root.getObserver?.()
  }

  getToolRegistry(): ToolRegistry {
    return this.root.getToolRegistry()
  }

  getConfirmationService(): ConfirmationService {
    return this.root.getConfirmationService()
  }

  getCatalog(): ModelsDevSource {
    return this.root.getCatalog()
  }

  getAgentLoader(): AgentLoader {
    return this.root.getAgentLoader()
  }

  get mcp(): McpTools {
    return this.root.mcp
  }

  get conversations(): Conversations {
    return this.root.conversations
  }

  async agent(name: string, options?: AgentRunnerOptions): Promise<AgentRunner> {
    const promptConfig = await this.root.getAgentLoader().loadAgentPrompt(name)
    return new AgentRunner(this, promptConfig, options)
  }

  loadAgents(configsDir?: string, skillsDir?: string): Promise<Record<string, AgentPromptConfig>> {
    return this.root.loadAgents(configsDir, skillsDir)
  }

  resolveModel(
    modelRef: string,
    defaultProvider?: string
  ): Promise<{ providerId: string; modelId: string; entry?: ModelCatalogEntry }> {
    return this.root.resolveModel(modelRef, defaultProvider)
  }

  use(name?: string): Promise<AiDriver> {
    return this.root.use(name)
  }

  driver(name?: string): Promise<AiDriver> {
    return this.root.driver(name)
  }

  shutdown(): Promise<void> {
    return this.root.shutdown()
  }

  testModel(
    target: ResolvedModel | ModelTestTarget | string,
    options?: Omit<TestModelOptions, 'factory' | 'resolver'>
  ): Promise<ModelTestResult> {
    return this.root.testModel(target, options)
  }

  generateText<T>(
    options: GenerateTextOptions<T> & { schema: z.ZodType<T>; approvals?: 'blocking' }
  ): Promise<GenerateTextResult<T> & { output: T }>
  generateText<T>(options: GenerateTextOptions<T> & { schema: z.ZodType<T> }): Promise<GenerateTextResult<T>>
  generateText(options: GenerateTextOptions): Promise<GenerateTextResult>
  generateText<T = unknown>(options: GenerateTextOptions<T>): Promise<GenerateTextResult<T>> {
    return this.root.generateText(this.mergedCallOptions(options) as GenerateTextOptions) as Promise<
      GenerateTextResult<T>
    >
  }

  streamText<T>(
    options: StreamTextOptions<T> & { schema: z.ZodType<T>; approvals?: 'blocking' }
  ): Promise<
    StreamTextResult<T> & {
      output: Promise<T>
      consume(): Promise<GenerateTextResult<T> & { output: T }>
    }
  >
  streamText<T>(options: StreamTextOptions<T> & { schema: z.ZodType<T> }): Promise<StreamTextResult<T>>
  streamText(options: StreamTextOptions): Promise<StreamTextResult>
  streamText<T = unknown>(options: StreamTextOptions<T>): Promise<StreamTextResult<T>> {
    return this.root.streamText(this.mergedCallOptions(options) as StreamTextOptions) as Promise<
      StreamTextResult<T>
    >
  }

  generateObject<T>(options: GenerateObjectOptions<T>): Promise<GenerateObjectResult<T>> {
    return this.root.generateObject(this.mergedCallOptions(options) as GenerateObjectOptions<T>)
  }

  /**
   * Merges this scope's defaults with a call's options, then narrows the conversation:
   * an owner-only default is not forwarded, and an id without an owner fails fast.
   */
  private mergedCallOptions<T extends AiDefaults>(options: T): T {
    const merged = mergeAiDefaults(this.defaults, options)
    return Object.assign(merged, { conversation: forwardableConversation(merged.conversation) })
  }

  chat(): ChatBuilder {
    return createChatBuilder(this)
  }
}
