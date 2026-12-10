import type { z } from 'zod'
import type { PrepareStepFunction, StopCondition, ToolSet } from 'ai'
import { randomUUID } from 'node:crypto'
import type { ApprovalDecision, ApprovalMode, PendingApproval } from '../approvals/types.js'
import type { CallBudget } from '../budget/call_budget.js'
import type { ConversationCallOptions } from '../conversations/types.js'
import type { ResumeCallOptions } from '../conversations/conversations.js'
import { emitAiEvent, type AiAgentEvent, type AiAgentEventBase } from '../events/agent_events.js'
import type { AiEvent, AiObserver } from '../events/types.js'
import { classifyErrorClass } from '../error_classifier.js'
import { sanitizeModelTestError } from '../models/test_model.js'
import type { FallbackEvent, ResolvedModel } from '../models/index.js'
import type {
  AiDefaults,
  GenerateObjectOptions,
  GenerateObjectResult,
  GenerateTextOptions,
  GenerateTextResult,
  PromptCacheOptions,
  ProviderOptions,
  StreamTextOptions,
  StreamTextResult,
} from '../types.js'
import { AiException } from '../errors.js'
import { combineSignals, composeEventHandlers, composeFallbackHandlers, forwardableConversation, mergeConversationDefaults } from '../manager/scoped_manager.js'
import { composeOnDemandPrompt, type AgentPromptConfig } from './loader.js'
import type { ToolPermission } from './manifest.js'
import { createLoadSkillTool, LOAD_SKILL_TOOL } from './skill_tool.js'
import { isMcpTool } from '../mcp/types.js'
import { permissionMarkOf } from '../guard/types.js'

/** Minimal manager surface required by `AgentRunner` (satisfied by both `AiManager` and `ScopedAiManager`). */
export interface AgentManagerClient {
  getDefaults?(): AiDefaults
  /** The manager-level observer raw `ai:*` events go to; agent events fall back to it. */
  getObserver?(): AiObserver | undefined
  /** Conversation API (`AiManager` / `ScopedAiManager`), used by `resume()`. */
  readonly conversations?: {
    resolveApprovals(
      id: string,
      owner: string,
      decisions: ApprovalDecision[],
      callOptions?: ResumeCallOptions
    ): Promise<GenerateTextResult>
    resume(id: string, owner: string, callOptions?: ResumeCallOptions): Promise<GenerateTextResult>
  }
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

/**
 * The caller's `prepareStep` with any `instructions` or `system` it returns removed: the agent's own prompt
 * stays the same on every step, so a caller cannot replace it mid-run.
 */
function keepAgentPrompt(prepareStep: PrepareStepFunction<ToolSet> | undefined): PrepareStepFunction<ToolSet> | undefined {
  if (!prepareStep) return undefined
  return async (context) => {
    const result = await prepareStep(context)
    if (!result || (result.instructions === undefined && result.system === undefined)) return result
    const { instructions: _instructions, system: _system, ...rest } = result
    return rest
  }
}

/** Fields every agent-pipeline event carries. */
type AgentEventRef = AiAgentEventBase

const STRICTNESS: Record<ToolPermission, number> = { allow: 0, ask: 1, deny: 2 }

/** The stricter of a permission and an optional mark. */
function stricterOf(base: ToolPermission, mark: ToolPermission | undefined): ToolPermission {
  return mark !== undefined && STRICTNESS[mark] > STRICTNESS[base] ? mark : base
}

export interface AgentRunnerOptions {
  tools?: ToolSet
  system?: string
  model?: string
  provider?: string
  /** Default dynamic model chain for this runner; overridden when a call passes `models`, `provider`, or `model`. */
  models?: Array<ResolvedModel | string>
  temperature?: number
  maxOutputTokens?: number
  /** @deprecated Use `maxOutputTokens`. */
  maxTokens?: number
  sessionId?: string
  toolGuard?: GenerateTextOptions['toolGuard']
  maxSteps?: number
  stopWhen?: StopCondition<ToolSet> | StopCondition<ToolSet>[]
  budget?: CallBudget
  conversation?: ConversationCallOptions
  approvals?: ApprovalMode
  jsonRecovery?: boolean
  promptCache?: PromptCacheOptions
  providerOptions?: ProviderOptions
  fallbackOnCredentialErrors?: boolean
  onEvent?: (event: AiEvent) => void | Promise<void>
  onFallback?: (event: FallbackEvent) => unknown
  abortSignal?: AbortSignal
  metadata?: Record<string, unknown>
  /** Receives agent-pipeline `AiEvent`s (`ai:agent:*`, `ai:approval:*`, `ai:cost`, …); observer errors are swallowed. */
  observer?: AiObserver
  /** When `true`, `run()` and `runStream()` apply the manifest's `outputSchema` if the call does not pass `schema`. */
  useManifestSchema?: boolean
  /**
   * Permission of tools the agent manifest does not mention. Default: 'allow' (the manifest then
   * acts as a deny/ask list). Use 'deny' for strict allow-list mode.
   */
  defaultToolPermission?: ToolPermission
  /**
   * Overrides the manifest `skillLoading` for this runner. `on-demand` offers the `loadSkill` tool and lists skill
   * names only; `eager` puts every skill body in the system prompt.
   */
  skillLoading?: 'eager' | 'on-demand'
}

/** Caller-supplied call fields that every agent call resolves the same way. */
interface SharedCallFields {
  system?: string
  model?: string
  provider?: string
  models?: Array<ResolvedModel | string>
  temperature?: number
  maxOutputTokens?: number
  /** @deprecated Use `maxOutputTokens`. */
  maxTokens?: number
  budget?: CallBudget
  fallbackOnCredentialErrors?: boolean
  onEvent?: (event: AiEvent) => void | Promise<void>
  onFallback?: (event: FallbackEvent) => unknown
  abortSignal?: AbortSignal
  metadata?: Record<string, unknown>
}

interface SharedCallOptions {
  agentName: string
  system: string
  model?: string
  provider?: string
  models?: Array<ResolvedModel | string>
  temperature?: number
  maxOutputTokens?: number
  budget?: CallBudget
  fallbackOnCredentialErrors?: boolean
  onEvent?: (event: AiEvent) => void | Promise<void>
  onFallback?: (event: FallbackEvent) => unknown
  abortSignal?: AbortSignal
  metadata?: Record<string, unknown>
}

export class AgentRunner {
  private manager: AgentManagerClient
  private config: AgentPromptConfig
  private defaultOptions: AgentRunnerOptions

  constructor(
    manager: AgentManagerClient,
    config: AgentPromptConfig,
    options: AgentRunnerOptions = {}
  ) {
    this.manager = manager
    this.config = config
    this.defaultOptions = options
    if (this.onDemand()) this.assertLoadSkillAllowed()
  }

  /** In on-demand mode the `loadSkill` tool must run, so a manifest that denies or asks for it is a config error. */
  private assertLoadSkillAllowed(): void {
    const own = Object.hasOwn(this.config.permissions, LOAD_SKILL_TOOL)
      ? this.config.permissions[LOAD_SKILL_TOOL]
      : undefined
    if (own === 'deny' || own === 'ask') {
      throw new AiException(
        `Agent "${this.config.id}" loads skills on demand, so its "${LOAD_SKILL_TOOL}" permission must be "allow", not "${own}".`,
        'E_AI_CONFIG_ERROR'
      )
    }
  }

  getId(): string {
    return this.config.id
  }

  getDescription(): string {
    return this.config.description
  }

  getSystemPrompt(): string {
    return this.config.systemPrompt
  }

  getConfig(): AgentPromptConfig {
    return this.config
  }

  getPermissions(): Record<string, ToolPermission> {
    return this.config.permissions
  }

  /**
   * A runner for the same agent with `overrides` applied over this runner's options. `agentAsTool` uses it to build
   * a sub-agent runner; a key set to `undefined` in `overrides` clears the option.
   */
  withOptions(overrides: AgentRunnerOptions): AgentRunner {
    return new AgentRunner(this.manager, this.config, { ...this.defaultOptions, ...overrides })
  }

  /**
   * A scoped runner for the same agent with `overrides` applied over this runner's options (observer preserved
   * unless overridden). Agent events emitted by its `run`/`resume` use the scoped options; `ScopedAiManager.withDefaults`
   * precedence is unchanged.
   */
  scoped(overrides: AgentRunnerOptions = {}): AgentRunner {
    return this.withOptions(overrides)
  }

  /**
   * The manifest's permission. Without one, an MCP tool is `deny` (fail-closed) and other tools get the default;
   * a permission the registry put on the tool can make that stricter (`ask`), never looser, so a marked tool
   * cannot get past a runner that denies by default.
   */
  private permissionFor(toolName: string, tool: unknown): ToolPermission {
    const own = Object.hasOwn(this.config.permissions, toolName)
      ? this.config.permissions[toolName]
      : undefined
    if (own !== undefined) return own
    const base: ToolPermission = isMcpTool(tool) ? 'deny' : (this.defaultOptions.defaultToolPermission ?? 'allow')
    return stricterOf(base, permissionMarkOf(tool))
  }

  /**
   * Filters tools according to the agent manifest. `deny` tools are removed; the permissions map is
   * returned so the manager enforces `ask` (human confirmation) and the tool guard at call time.
   */
  private prepareTools(runtimeTools?: ToolSet): {
    tools: ToolSet | undefined
    toolPermissions: Record<string, ToolPermission>
  } {
    const rawTools = runtimeTools ?? this.defaultOptions.tools
    if (this.onDemand() && rawTools && Object.hasOwn(rawTools, LOAD_SKILL_TOOL)) {
      throw new AiException(
        `Tool name "${LOAD_SKILL_TOOL}" is reserved for skills on demand in agent "${this.config.id}".`,
        'E_AI_INVALID_ARGUMENT'
      )
    }
    const toolPermissions: Record<string, ToolPermission> = {}
    if (!rawTools || Object.keys(rawTools).length === 0) {
      return { tools: undefined, toolPermissions }
    }

    const filtered: ToolSet = {}
    for (const [name, tool] of Object.entries(rawTools)) {
      const permission = this.permissionFor(name, tool)
      if (permission === 'deny') {
        continue
      }
      filtered[name] = tool
      toolPermissions[name] = permission
    }

    return {
      tools: Object.keys(filtered).length > 0 ? filtered : undefined,
      toolPermissions,
    }
  }

  private onDemand(): boolean {
    return (this.defaultOptions.skillLoading ?? this.config.skillLoading) === 'on-demand'
  }

  /**
   * The agent's own system prompt. `eager` forces every skill body in, for calls with no tool loop (structured output).
   * The config's own prompt is returned when its mode already matches.
   */
  private agentPrompt(eager = false): string {
    const wantOnDemand = !eager && this.onDemand()
    if (wantOnDemand === (this.config.skillLoading === 'on-demand')) return this.config.systemPrompt
    return wantOnDemand
      ? composeOnDemandPrompt(this.config.body, this.config.skillEntries)
      : this.config.eagerSystemPrompt
  }

  /** Adds the `loadSkill` tool in on-demand mode, with an explicit `allow` so the default permission cannot deny it. */
  private withSkillTool(prepared: {
    tools: ToolSet | undefined
    toolPermissions: Record<string, ToolPermission>
  }): { tools: ToolSet | undefined; toolPermissions: Record<string, ToolPermission> } {
    if (!this.onDemand() || this.config.skillEntries.length === 0) return prepared
    return {
      tools: { ...prepared.tools, [LOAD_SKILL_TOOL]: createLoadSkillTool({ skills: this.config.skillEntries }) },
      toolPermissions: { ...prepared.toolPermissions, [LOAD_SKILL_TOOL]: 'allow' },
    }
  }

  private mergedSystem(agentPrompt: string, extra?: string): string {
    return [agentPrompt, this.defaultOptions.system, extra].filter(Boolean).join('\n\n')
  }

  /**
   * Fields every agent call resolves the same way: caller value, then runner default, then manifest.
   */
  private sharedCallOptions(baseOpts: SharedCallFields, eager = false): SharedCallOptions {
    const hasCallerModels = baseOpts.models !== undefined
    const hasCallerTarget = baseOpts.provider !== undefined || baseOpts.model !== undefined
    const hasRunnerTarget =
      this.defaultOptions.models !== undefined ||
      this.defaultOptions.provider !== undefined ||
      this.defaultOptions.model !== undefined
    let scopedDefaults: AiDefaults | undefined
    try {
      scopedDefaults = this.manager.getDefaults?.()
    } catch {
      scopedDefaults = undefined
    }
    const scopedHasModels = Boolean(scopedDefaults?.models?.length)
    const scopedHasTarget = scopedDefaults?.provider !== undefined || scopedDefaults?.model !== undefined
    const suppressManifestTarget =
      (scopedHasModels || scopedHasTarget) && !hasCallerModels && !hasCallerTarget && !hasRunnerTarget

    const models = hasCallerModels ? baseOpts.models : hasCallerTarget ? undefined : this.defaultOptions.models
    const metadata =
      this.defaultOptions.metadata || baseOpts.metadata
        ? { ...this.defaultOptions.metadata, ...baseOpts.metadata }
        : undefined
    const abortSignal = combineSignals(this.defaultOptions.abortSignal, baseOpts.abortSignal)
    const onEvent = composeEventHandlers(this.defaultOptions.onEvent, baseOpts.onEvent)
    const onFallback = composeFallbackHandlers(this.defaultOptions.onFallback, baseOpts.onFallback)

    return {
      agentName: this.config.id,
      system: this.mergedSystem(this.agentPrompt(eager), baseOpts.system),
      model: suppressManifestTarget ? undefined : (baseOpts.model ?? this.defaultOptions.model ?? this.config.model),
      provider: suppressManifestTarget
        ? undefined
        : (baseOpts.provider ?? this.defaultOptions.provider ?? this.config.provider),
      models,
      temperature: baseOpts.temperature ?? this.defaultOptions.temperature ?? this.config.temperature,
      maxOutputTokens: this.maxOutputTokens(baseOpts),
      budget: baseOpts.budget ?? this.defaultOptions.budget,
      fallbackOnCredentialErrors: baseOpts.fallbackOnCredentialErrors ?? this.defaultOptions.fallbackOnCredentialErrors,
      onEvent,
      onFallback,
      abortSignal,
      metadata,
    }
  }

  private textCallDefaults(
    baseOpts: GenerateTextOptions,
    conversation: ConversationCallOptions | undefined = this.conversationFor(baseOpts)
  ): Partial<GenerateTextOptions> {
    const schema =
      baseOpts.schema ?? (this.defaultOptions.useManifestSchema ? this.config.outputSchema : undefined)
    return {
      maxSteps: baseOpts.maxSteps ?? this.defaultOptions.maxSteps ?? this.config.stopSteps,
      stopWhen: baseOpts.stopWhen ?? this.defaultOptions.stopWhen,
      schema,
      conversation,
      approvals: baseOpts.approvals ?? this.defaultOptions.approvals,
      jsonRecovery: baseOpts.jsonRecovery ?? this.defaultOptions.jsonRecovery,
      promptCache: baseOpts.promptCache ?? this.defaultOptions.promptCache,
      providerOptions:
        this.defaultOptions.providerOptions || baseOpts.providerOptions
          ? { ...this.defaultOptions.providerOptions, ...baseOpts.providerOptions }
          : undefined,
    }
  }

  /**
   * The call's conversation merged over this runner's scoped defaults, so a scoped `owner` survives a call that only
   * passes `conversation.id`. Precedence: scoped manager defaults, then runner defaults, then the call. Returns
   * `undefined` when no conversation id is known (an owner-only default is not a conversation by itself) and throws
   * `E_AI_INVALID_ARGUMENT` when an id has no owner.
   */
  private conversationFor(options: GenerateTextOptions): ConversationCallOptions | undefined {
    let scoped: Partial<ConversationCallOptions> | undefined
    try {
      // `ScopedAiManager` / `ai.withDefaults` store `{ owner }` here; a throwing getDefaults must not break a run.
      scoped = this.manager.getDefaults?.()?.conversation
    } catch {
      scoped = undefined
    }
    return forwardableConversation(
      mergeConversationDefaults(
        scoped,
        mergeConversationDefaults(this.defaultOptions.conversation, options.conversation)
      )
    )
  }

  /**
   * Executes a text generation step with agent instructions, budget tracking, and tool permissions.
   *
   * Security: `tools`, `toolPermissions`, `system` and `toolGuard` are spread AFTER the caller's
   * options so a caller can neither re-introduce a denied tool nor replace the agent's prompt.
   */
  run<T>(
    promptOrOptions: GenerateTextOptions<T> & { schema: z.ZodType<T>; approvals?: 'blocking' }
  ): Promise<GenerateTextResult<T> & { output: T }>
  run<T>(promptOrOptions: GenerateTextOptions<T> & { schema: z.ZodType<T> }): Promise<GenerateTextResult<T>>
  run(promptOrOptions: string | GenerateTextOptions): Promise<GenerateTextResult>
  async run<T = unknown>(promptOrOptions: string | GenerateTextOptions<T>): Promise<GenerateTextResult<T>> {
    const baseOpts: GenerateTextOptions =
      typeof promptOrOptions === 'string' ? { prompt: promptOrOptions } : ({ ...promptOrOptions } as GenerateTextOptions)

    const { tools, toolPermissions } = this.withSkillTool(this.prepareTools(baseOpts.tools))
    const shared = this.sharedCallOptions(baseOpts)
    const conversation = this.conversationFor(baseOpts)
    const runId = randomUUID()
    const startedAt = Date.now()
    let callId: string = runId

    const innerOnEvent = shared.onEvent
    const onEvent = async (event: AiEvent): Promise<void> => {
      if (event.type === 'call:started') callId = event.callId
      try {
        await innerOnEvent?.(event)
      } finally {
        await this.forwardAgentEvent(event, () => this.agentRef(runId, callId, conversation))
      }
    }

    await this.emitAgent({ type: 'agent:started', ...this.agentRef(runId, callId, conversation) })
    try {
      const result = (await this.manager.generateText({
        ...baseOpts,
        ...this.textCallDefaults(baseOpts, conversation),
        ...shared,
        onEvent,
        tools,
        toolPermissions,
        toolGuard: baseOpts.toolGuard ?? this.defaultOptions.toolGuard,
        prepareStep: keepAgentPrompt(baseOpts.prepareStep),
      })) as GenerateTextResult<T>
      await this.emitFinished(result, this.agentRef(runId, callId, conversation), Date.now() - startedAt)
      return result
    } catch (err) {
      await this.emitFailed(err, this.agentRef(runId, callId, conversation), Date.now() - startedAt)
      throw err
    }
  }

  /**
   * Resumes a conversation paused at an `ask` tool by delegating to the conversation API
   * (`ai.conversations.resolveApprovals` when there are `decisions`, `ai.conversations.resume` otherwise),
   * then emits `approval:decided` per decision and `approval:resumed`.
   *
   * Requires `conversation: { id, owner }` (from the call or the scoped defaults). The prompt/messages are not
   * used by a resumed step: only the remaining call options are forwarded.
   */
  async resume(
    promptOrOptions: string | GenerateTextOptions = {},
    decisions: ApprovalDecision[] = []
  ): Promise<GenerateTextResult> {
    const baseOpts: GenerateTextOptions =
      typeof promptOrOptions === 'string' ? { prompt: promptOrOptions } : { ...promptOrOptions }
    const conversation = this.conversationFor(baseOpts)
    if (!conversation?.id || !conversation.owner) {
      throw new AiException('resume needs conversation: { id, owner }', 'E_AI_INVALID_ARGUMENT')
    }
    const conversations = this.manager.conversations
    if (!conversations) {
      throw new AiException('resume needs a manager with conversations', 'E_AI_CONFIG_ERROR')
    }

    // Use the same defaults as `run()`: a resumed step still needs the runner's tools (an approved tool is
    // otherwise reported as unavailable), model chain, system prompt, budget and abort signal.
    const { tools, toolPermissions } = this.withSkillTool(this.prepareTools(baseOpts.tools))
    const {
      prompt: _prompt,
      messages: _messages,
      conversation: _conversation,
      approvals: _approvals,
      ...callOptions
    } = {
      ...baseOpts,
      ...this.textCallDefaults(baseOpts, conversation),
      ...this.sharedCallOptions(baseOpts),
      tools,
      toolPermissions,
      toolGuard: baseOpts.toolGuard ?? this.defaultOptions.toolGuard,
    }

    const result =
      decisions.length > 0
        ? await conversations.resolveApprovals(
            conversation.id,
            conversation.owner,
            decisions,
            callOptions as ResumeCallOptions
          )
        : await conversations.resume(conversation.id, conversation.owner, callOptions as ResumeCallOptions)

    const runId = randomUUID()
    const ref = this.agentRef(runId, runId, conversation)
    for (const decision of decisions) {
      await this.emitAgent({
        type: 'approval:decided',
        ...ref,
        approvalId: decision.approvalId,
        approved: decision.approved,
        ...(decision.reason !== undefined ? { message: decision.reason } : {}),
      })
    }
    await this.emitAgent({ type: 'approval:resumed', ...ref })
    return result
  }

  // --- agent event emission -------------------------------------------------

  /** The observer agent events go to: explicit `observer`, else a scoped `observer` default. */
  private observerFor(): AiObserver | undefined {
    return this.defaultOptions.observer ?? this.manager.getDefaults?.()?.observer ?? this.manager.getObserver?.()
  }

  private agentRef(
    runId: string,
    callId: string,
    conversation: ConversationCallOptions | undefined
  ): AgentEventRef {
    return {
      callId,
      agentName: this.config.id,
      runId,
      ...(conversation?.id ? { conversationId: conversation.id } : {}),
      ...(conversation?.owner ? { owner: conversation.owner } : {}),
    }
  }

  private async emitAgent(event: AiAgentEvent): Promise<void> {
    // Observer resolution must never break the run; `emitAiEvent` swallows observer.emit errors.
    let observer: AiObserver | undefined
    try {
      observer = this.observerFor()
    } catch {
      observer = undefined
    }
    await emitAiEvent(observer, event)
  }

  /** Maps a raw call event to agent-pipeline events on `observer`. */
  private async forwardAgentEvent(
    event: AiEvent,
    ref: () => AgentEventRef
  ): Promise<void> {
    if (event.type === 'step:finished') {
      const base = ref()
      await this.emitAgent({ type: 'agent:phase', ...base, phase: 'step', message: `step ${event.stepNumber}` })
      for (const call of event.toolCalls) {
        await this.emitAgent({
          type: 'agent:tool_call',
          ...base,
          toolName: call.toolName,
          toolCallId: call.toolCallId,
          input: call.input,
        })
        if (call.output !== undefined || call.invalid) {
          await this.emitAgent({
            type: 'agent:tool_result',
            ...base,
            toolName: call.toolName,
            toolCallId: call.toolCallId,
            ...(call.output !== undefined ? { output: call.output } : {}),
            ...(call.invalid ? { message: 'invalid tool call; the tool did not run' } : {}),
          })
        }
      }
    }
  }

  private async emitFinished(
    result: GenerateTextResult,
    base: AgentEventRef,
    durationMs: number
  ): Promise<void> {
    await this.emitAgent({
      type: 'agent:finished',
      ...base,
      ...(result.usage ? { usage: result.usage } : {}),
      ...(result.costUsd !== undefined ? { costUsd: result.costUsd } : {}),
      durationMs,
    })
    await this.emitAgent({
      type: 'cost',
      ...base,
      ...(result.costUsd !== undefined ? { costUsd: result.costUsd } : {}),
      ...(result.usage ? { usage: result.usage } : {}),
      durationMs,
    })
    if (result.status === 'awaiting-approval') {
      for (const pending of result.pendingApprovals ?? []) await this.emitPendingApproval(base, pending)
    }
    for (const approvalId of result.expiredApprovalIds ?? []) {
      await this.emitAgent({
        type: 'approval:decided',
        ...base,
        approvalId,
        approved: false,
        message: 'expired',
      })
    }
  }

  private async emitPendingApproval(
    base: AgentEventRef,
    pending: PendingApproval
  ): Promise<void> {
    await this.emitAgent({
      type: 'approval:pending',
      ...base,
      approvalId: pending.approvalId,
      toolName: pending.toolName,
      toolCallId: pending.toolCallId,
      ...(pending.reason !== undefined ? { message: pending.reason } : {}),
    })
  }

  private async emitFailed(
    err: unknown,
    base: AgentEventRef,
    durationMs: number
  ): Promise<void> {
    await this.emitAgent({
      type: 'agent:failed',
      ...base,
      errorClass: classifyErrorClass(err),
      message: sanitizeModelTestError(err instanceof Error ? err.message : String(err)),
      durationMs,
    })
  }

  /**
   * Streams responses with agent instructions, skills, and budget attribution.
   */
  runStream<T>(
    promptOrOptions: StreamTextOptions<T> & { schema: z.ZodType<T>; approvals?: 'blocking' }
  ): Promise<
    StreamTextResult<T> & {
      output: Promise<T>
      consume(): Promise<GenerateTextResult<T> & { output: T }>
    }
  >
  runStream<T>(promptOrOptions: StreamTextOptions<T> & { schema: z.ZodType<T> }): Promise<StreamTextResult<T>>
  runStream(promptOrOptions: string | StreamTextOptions): Promise<StreamTextResult>
  async runStream<T = unknown>(promptOrOptions: string | StreamTextOptions<T>): Promise<StreamTextResult<T>> {
    const baseOpts: StreamTextOptions =
      typeof promptOrOptions === 'string' ? { prompt: promptOrOptions } : ({ ...promptOrOptions } as StreamTextOptions)

    const { tools, toolPermissions } = this.withSkillTool(this.prepareTools(baseOpts.tools))

    return this.manager.streamText({
      ...baseOpts,
      ...this.textCallDefaults(baseOpts),
      ...this.sharedCallOptions(baseOpts),
      tools,
      toolPermissions,
      toolGuard: baseOpts.toolGuard ?? this.defaultOptions.toolGuard,
      prepareStep: keepAgentPrompt(baseOpts.prepareStep),
    }) as Promise<StreamTextResult<T>>
  }

  /** Alias of `runStream()`. */
  stream<T>(
    promptOrOptions: StreamTextOptions<T> & { schema: z.ZodType<T>; approvals?: 'blocking' }
  ): Promise<
    StreamTextResult<T> & {
      output: Promise<T>
      consume(): Promise<GenerateTextResult<T> & { output: T }>
    }
  >
  stream<T>(promptOrOptions: StreamTextOptions<T> & { schema: z.ZodType<T> }): Promise<StreamTextResult<T>>
  stream(promptOrOptions: string | StreamTextOptions): Promise<StreamTextResult>
  stream<T = unknown>(promptOrOptions: string | StreamTextOptions<T>): Promise<StreamTextResult<T>> {
    return this.runStream(promptOrOptions as StreamTextOptions) as Promise<StreamTextResult<T>>
  }

  /**
   * Generates structured output conforming to a Zod schema or the agent's outputSchema.
   */
  async runStructured<T>(
    schema?: z.ZodType<T>,
    promptOrOptions?: string | Partial<GenerateObjectOptions<T>>
  ): Promise<GenerateObjectResult<T>> {
    const targetSchema = schema ?? (this.config.outputSchema as z.ZodType<T> | undefined)
    if (!targetSchema) {
      throw new Error(`No schema provided for structured output in agent "${this.config.id}"`)
    }

    const baseOpts: Partial<GenerateObjectOptions<T>> =
      typeof promptOrOptions === 'string' ? { prompt: promptOrOptions } : (promptOrOptions ?? {})

    return this.manager.generateObject({
      ...baseOpts,
      ...this.sharedCallOptions(baseOpts, true),
      jsonRecovery: baseOpts.jsonRecovery ?? this.defaultOptions.jsonRecovery,
      schema: targetSchema,
      schemaName: baseOpts.schemaName ?? this.config.outputSchemaName ?? this.config.id,
    })
  }

  private maxOutputTokens(
    opts: { maxOutputTokens?: number; maxTokens?: number }
  ): number | undefined {
    return (
      opts.maxOutputTokens ??
      opts.maxTokens ??
      this.defaultOptions.maxOutputTokens ??
      this.defaultOptions.maxTokens ??
      this.config.maxTokens
    )
  }
}
