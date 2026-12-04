import type { ModelMessage, StopCondition, ToolSet } from 'ai'
import type { z } from 'zod'
import type { ApprovalMode } from '../approvals/types.js'
import type { CallBudget } from '../budget/call_budget.js'
import type { ConversationCallOptions } from '../conversations/types.js'
import type { AiEvent } from '../events/types.js'
import type { ToolPermission } from '../guard/types.js'
import type { FallbackEvent, ResolvedModel } from '../models/index.js'
import type {
  ChatMessage,
  GenerateTextOptions,
  GenerateTextResult,
  PromptCacheOptions,
  ProviderOptions,
  StreamTextOptions,
  StreamTextResult,
  ToolGuardOptions,
} from '../types.js'

export interface ChatTarget {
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
}

export interface ChatBuilder<T = unknown, HasSchema extends boolean = false> {
  system(prompt: string): ChatBuilder<T, HasSchema>
  user(content: string): ChatBuilder<T, HasSchema>
  assistant(content: string): ChatBuilder<T, HasSchema>
  provider(name: string): ChatBuilder<T, HasSchema>
  model(name: string): ChatBuilder<T, HasSchema>
  models(chain: Array<ResolvedModel | string>): ChatBuilder<T, HasSchema>
  temperature(val: number): ChatBuilder<T, HasSchema>
  maxOutputTokens(tokens: number): ChatBuilder<T, HasSchema>
  agent(name: string): ChatBuilder<T, HasSchema>
  tools(tools: ToolSet): ChatBuilder<T, HasSchema>
  toolPermissions(permissions: Record<string, ToolPermission>): ChatBuilder<T, HasSchema>
  toolGuard(guard: ToolGuardOptions): ChatBuilder<T, HasSchema>
  maxSteps(steps: number): ChatBuilder<T, HasSchema>
  stopWhen(condition: StopCondition<ToolSet> | StopCondition<ToolSet>[]): ChatBuilder<T, HasSchema>
  schema<U>(schema: z.ZodType<U>): ChatBuilder<U, true>
  conversation(options: ConversationCallOptions): ChatBuilder<T, HasSchema>
  approvals(mode: ApprovalMode): ChatBuilder<T, HasSchema>
  budget(budget: CallBudget): ChatBuilder<T, HasSchema>
  jsonRecovery(enabled?: boolean): ChatBuilder<T, HasSchema>
  promptCache(cache: PromptCacheOptions): ChatBuilder<T, HasSchema>
  providerOptions(options: ProviderOptions): ChatBuilder<T, HasSchema>
  fallbackOnCredentialErrors(enabled?: boolean): ChatBuilder<T, HasSchema>
  onEvent(handler: (event: AiEvent) => void | Promise<void>): ChatBuilder<T, HasSchema>
  onFallback(handler: (event: FallbackEvent) => unknown): ChatBuilder<T, HasSchema>
  abortSignal(signal: AbortSignal): ChatBuilder<T, HasSchema>
  metadata(meta: Record<string, unknown>): ChatBuilder<T, HasSchema>
  generate(): Promise<HasSchema extends true ? GenerateTextResult<T> & { output: T } : GenerateTextResult<T>>
  stream(streamOpts?: Pick<StreamTextOptions<T>, 'onChunk' | 'onFinish'>): Promise<
    HasSchema extends true
      ? StreamTextResult<T> & {
          output: Promise<T>
          consume(): Promise<GenerateTextResult<T> & { output: T }>
        }
      : StreamTextResult<T>
  >
}

/** Fluent conversation builder (Laravel AI / Prism syntax style). */
export function createChatBuilder(target: ChatTarget): ChatBuilder {
  const messages: ChatMessage[] = []
  const opts: GenerateTextOptions = {}

  const builder: ChatBuilder<unknown, false> = {
    system: (prompt: string) => {
      opts.system = prompt
      return builder
    },
    user: (content: string) => {
      messages.push({ role: 'user', content })
      return builder
    },
    assistant: (content: string) => {
      messages.push({ role: 'assistant', content })
      return builder
    },
    provider: (name: string) => {
      opts.provider = name
      return builder
    },
    model: (name: string) => {
      opts.model = name
      return builder
    },
    models: (chain: Array<ResolvedModel | string>) => {
      opts.models = chain
      return builder
    },
    temperature: (val: number) => {
      opts.temperature = val
      return builder
    },
    maxOutputTokens: (tokens: number) => {
      opts.maxOutputTokens = tokens
      return builder
    },
    agent: (name: string) => {
      opts.agentName = name
      return builder
    },
    tools: (tools: ToolSet) => {
      opts.tools = tools
      return builder
    },
    toolPermissions: (permissions: Record<string, ToolPermission>) => {
      opts.toolPermissions = permissions
      return builder
    },
    toolGuard: (guard: ToolGuardOptions) => {
      opts.toolGuard = guard
      return builder
    },
    maxSteps: (steps: number) => {
      opts.maxSteps = steps
      return builder
    },
    stopWhen: (condition: StopCondition<ToolSet> | StopCondition<ToolSet>[]) => {
      opts.stopWhen = condition
      return builder
    },
    schema: <U>(schema: z.ZodType<U>) => {
      opts.schema = schema
      return builder as unknown as ChatBuilder<U, true>
    },
    conversation: (conversation: ConversationCallOptions) => {
      opts.conversation = conversation
      return builder
    },
    approvals: (mode: ApprovalMode) => {
      opts.approvals = mode
      return builder
    },
    budget: (budget: CallBudget) => {
      opts.budget = budget
      return builder
    },
    jsonRecovery: (enabled = true) => {
      opts.jsonRecovery = enabled
      return builder
    },
    promptCache: (cache: PromptCacheOptions) => {
      opts.promptCache = cache
      return builder
    },
    providerOptions: (providerOptions: ProviderOptions) => {
      opts.providerOptions = providerOptions
      return builder
    },
    fallbackOnCredentialErrors: (enabled = true) => {
      opts.fallbackOnCredentialErrors = enabled
      return builder
    },
    onEvent: (handler: (event: AiEvent) => void | Promise<void>) => {
      opts.onEvent = handler
      return builder
    },
    onFallback: (handler: (event: FallbackEvent) => unknown) => {
      opts.onFallback = handler
      return builder
    },
    abortSignal: (signal: AbortSignal) => {
      opts.abortSignal = signal
      return builder
    },
    metadata: (meta: Record<string, unknown>) => {
      opts.metadata = { ...opts.metadata, ...meta }
      return builder
    },
    generate: () =>
      target.generateText({
        ...opts,
        messages: messages as ModelMessage[],
      }) as Promise<GenerateTextResult>,
    stream: (streamOpts) =>
      target.streamText({
        ...opts,
        ...streamOpts,
        messages: messages as ModelMessage[],
      }) as Promise<StreamTextResult>,
  }

  return builder
}
