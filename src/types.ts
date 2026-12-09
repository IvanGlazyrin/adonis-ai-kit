import type { z } from 'zod'
import type {
  LanguageModel,
  ModelMessage,
  PrepareStepFunction,
  StepResult,
  StopCondition,
  StreamTextResult as AiStreamTextResult,
  TelemetryOptions,
  TextStreamPart,
  ToolCallRepairFunction,
  ToolSet,
} from 'ai'
import type { CostSink, CostSinkFn, ModelPricing } from './budget/types.js'
import type { ActionGuard, ToolPermission } from './guard/types.js'
import type { ConfirmationService } from './guard/confirmation.js'
import type { AcpPermissionPolicy, AcpProviderConfig } from './acp/types.js'
import type { ModelResolver } from './models/catalog_resolver.js'
import type { FallbackEvent } from './models/model_chain.js'
import type { LanguageModelSource, ResolvedModel } from './models/types.js'
import type { ConversationCallOptions, ConversationStore } from './conversations/types.js'
import type { ApprovalSecret } from './approvals/secret.js'
import type { McpConfig } from './mcp/types.js'
import type { AiEvent, AiObserver } from './events/types.js'
import type { CallBudget } from './budget/call_budget.js'
import type { ApprovalMode, PendingApproval } from './approvals/types.js'

export type CircuitBreakerState = 'closed' | 'open' | 'half_open'

export interface CircuitBreakerConfig {
  /**
   * Number of consecutive failures before opening the circuit breaker.
   * Default: 5
   */
  failureThreshold?: number
  /**
   * Cooldown period in milliseconds before attempting recovery.
   * Default: 30000 (30 seconds)
   */
  recoveryTimeoutMs?: number
  /**
   * Number of SUCCESSFUL probe requests in half-open state required to close the circuit.
   * Default: 2
   */
  halfOpenMaxAttempts?: number
  /**
   * Maximum number of probe requests allowed in flight at the same time while half-open.
   * Further requests are rejected until a probe finishes. Default: 1
   */
  halfOpenMaxConcurrent?: number
  /**
   * Maximum number of keys the breaker tracks. When it is exceeded, the least recently used key that
   * is closed, has no failures and has no probe in flight is dropped. Open and half-open keys are never
   * dropped, so the count can stay above the limit while every key is unhealthy. A value below 1 or
   * that is not an integer is ignored. Default: 10000
   */
  maxKeys?: number
  /**
   * Optional callback when circuit breaker state changes. Errors thrown here are swallowed.
   * The first argument is the breaker key (`provider:model`).
   */
  onStateChange?: (key: string, from: CircuitBreakerState, to: CircuitBreakerState) => void
}

export interface CircuitBreakerStats {
  state: CircuitBreakerState
  failures: number
  successes: number
  lastFailureTime: number | null
  nextAttemptAllowedAt: number | null
}

export interface BaseProviderConfig {
  defaultModel?: string
  headers?: Record<string, string>
  baseURL?: string
  /** Custom HTTP transport for this provider's requests (overrides `AiConfig.fetch`). */
  fetch?: typeof fetch
}

export interface OpenAIProviderConfig extends BaseProviderConfig {
  driver: 'openai'
  apiKey?: string
  organization?: string
  project?: string
}

export interface AnthropicProviderConfig extends BaseProviderConfig {
  driver: 'anthropic'
  apiKey?: string
}

export interface GoogleProviderConfig extends BaseProviderConfig {
  driver: 'google' | 'gemini'
  apiKey?: string
}

export interface GroqProviderConfig extends BaseProviderConfig {
  driver: 'groq'
  apiKey?: string
}

export interface OllamaProviderConfig extends BaseProviderConfig {
  driver: 'ollama'
  baseURL?: string
}

export interface CustomProviderConfig extends BaseProviderConfig {
  driver: 'custom'
  /** Returns an AI SDK language model, or a function `(modelId) => LanguageModel`. */
  factory: (
    config: CustomProviderConfig
  ) => Promise<LanguageModel | ((modelId: string) => LanguageModel)> | LanguageModel | ((modelId: string) => LanguageModel)
}

export type {
  AcpProviderConfig,
  AcpMcpServerConfig,
  AcpAgentConfig,
  AcpAgentRuntimeConfig,
  AcpPermissionPolicy,
} from './acp/types.js'

export type ProviderConfig =
  | OpenAIProviderConfig
  | AnthropicProviderConfig
  | GoogleProviderConfig
  | GroqProviderConfig
  | OllamaProviderConfig
  | AcpProviderConfig
  | CustomProviderConfig

export interface BudgetConfig {
  maxTokensPerRequest?: number
  maxCostPerRequestUsd?: number
  defaultAgentName?: string
  pricing?: Record<string, ModelPricing>
  /**
   * Stop the tool loop after the step that goes over `maxTokensPerRequest` or `maxCostPerRequestUsd`, instead of
   * only logging a warning. Default: false.
   */
  enforce?: boolean
  /**
   * Called for every cost record, e.g. to persist it to a database. A `CostSinkFn` `(record) => ...` or a `CostSink`
   * `{ record(record) {...} }` (e.g. `LucidCostSink` writing `llm_cost_records`). It may be async, but it is
   * never awaited; a thrown error or a rejection is logged (`CostSinkError`) and never fails the call; no sink
   * failure breaks `AiManager`. Read only when the manager creates its own `CostTracker`.
   */
  sink?: CostSink | CostSinkFn
  /**
   * Maximum number of cost records kept in memory (oldest evicted first); `0` keeps aggregates only.
   * Default: 10_000. Read only when the manager creates its own `CostTracker`.
   */
  maxRecords?: number
}

export interface CatalogConfig {
  /**
   * Whether to prefer cached models.dev catalog if available.
   * Default: true
   */
  preferCache?: boolean
  /**
   * Custom path to models.dev.json cache file.
   */
  cachePath?: string
  /**
   * Custom path to override models catalog json file.
   */
  overridePath?: string
  /**
   * Which system providers to inject into the catalog when missing: built-in
   * `fallback` providers (openai / anthropic / google) and `acp` agents (`acp-<id>`).
   * Both default to true.
   */
  systemProviders?: { fallback?: boolean; acp?: boolean }
  /**
   * Whether to automatically fetch and update model pricing from models.dev into the budget tracker.
   * Default: true
   */
  autoPricing?: boolean
  /**
   * How long a cached catalog (memory and disk) stays fresh before it is refreshed, in ms.
   * Default: 24 hours
   */
  ttlMs?: number
}

/** `AiConfig.transmit`: optional `@adonisjs/transmit` wiring for `AiProvider`. */
export interface AiTransmitConfig {
  /** Which channel an event goes to. `null` / `undefined` / `''` skips a given event. Default `'ai'`. */
  channelFor?: string | ((event: AiEvent) => string | null | undefined)
  /** Register `@adonisjs/transmit` `__transmit/*` routes in `AiProvider.boot()`. Default `false`. */
  registerRoutes?: boolean
  /** Optional `Route` modifier passed to `transmit.registerRoutes(...)`. */
  routeHandlerModifier?: (route: any) => void
}

export interface AiConfig {
  /**
   * Default provider key (e.g. 'openai')
   */
  default: string
  /**
   * Configured providers
   */
  providers: Record<string, ProviderConfig>
  /**
   * Ordered list of provider keys to try if the primary provider fails.
   * Only providers listed here are used as fallbacks; ACP agents (local CLIs with shell/file
   * access) are never added automatically.
   */
  fallbackCascade?: string[]
  /**
   * Model to use on a given fallback provider. When absent, the fallback provider's own
   * `defaultModel` is used; the model requested for the primary provider is never forwarded.
   */
  fallbackModels?: Record<string, string>
  /**
   * Resilience circuit breaker configuration
   */
  circuitBreaker?: CircuitBreakerConfig
  /**
   * Token and cost budget configuration
   */
  budget?: BudgetConfig
  /**
   * models.dev catalog discovery & metadata caching configuration
   */
  catalog?: CatalogConfig
  /**
   * Path to agent configuration markdown files directory (defaults to resources/agent-configs)
   */
  agentConfigsDir?: string
  /**
   * Path to agent skills markdown files directory (defaults to resources/agent-skills)
   */
  agentSkillsDir?: string
  /**
   * Whether to log detailed AI calls
   *
   * @deprecated Not used; will be removed in 2.0.
   */
  logging?: boolean
  /**
   * Resolves string entries of a call's `models` chain. Set to `'catalog'` to use the manager's built-in
   * `ModelsDevSource` and configured provider keys/URLs; omit to require explicit `ResolvedModel` entries.
   */
  resolver?: ModelResolver | 'catalog'
  /**
   * Ordered chain of models (`ResolvedModel` or string refs) used when a call specifies neither `models`
   * nor an explicit `provider` / `model`. When absent or empty, `default` and `fallbackCascade` are used.
   */
  defaultModels?: Array<ResolvedModel | string>
  /**
   * Default `fetch` transport for provider SDK requests, `LanguageModelFactory` chains, and `models.dev`
   * catalog downloads (for example an undici `fetch` configured with a proxy dispatcher).
   */
  fetch?: typeof fetch
  /** Per-request timeout in ms for `LanguageModelFactory` chains. Default: 180_000. */
  timeoutMs?: number
  /** Defaults for ACP drivers created lazily by `LanguageModelFactory`. */
  acp?: {
    permissionPolicy?: AcpPermissionPolicy
    inheritEnv?: boolean
    shareDriver?: boolean
    env?: Record<string, string>
  }
  /** Default `jsonRecovery` setting for calls that pass `schema`. Default: false. */
  jsonRecovery?: boolean
  /**
   * Builds language models for `models` chains. Defaults to a `LanguageModelFactory` created lazily;
   * `fakeLanguageModels()` (from `adonis-ai-kit/testing`) is a test replacement.
   */
  languageModels?: LanguageModelSource
  /**
   * Conversation history (see `adonis-ai-kit/conversations`). Without `store`, an in-memory store is used
   * (`MemoryConversationStore`, `durable: false`).
   *
   * - `store`: a `ConversationStore`, `'memory'`, or `'lucid'`. `'lucid'` (and `durable`, when `@adonisjs/lucid`
   *   is present) auto-wires a durable `LucidConversationStore` resolving `lucid.db`
   *   (`app.container.make('lucid.db')`, else `@adonisjs/lucid/services/db`). When Lucid is present and
   *   `conversations.durable === true`, a `LucidConversationStore` is used by default; `MemoryConversationStore`
   *   remains the default otherwise.
   * - `durable`: request a durable store. With `@adonisjs/lucid`, auto-wires `LucidConversationStore`.
   *   `approvals.mode: 'resumable'` requires a durable store (`conversations.durable`/`store`, or
   *   `approvals.allowVolatileStore`); `LucidConversationStore.durable === true`.
   * - `connection` / `conversationsTable` / `messagesTable`: passed to an auto-wired `LucidConversationStore`.
   */
  conversations?: ConversationsConfig
  /**
   * Default for `ModelChainCallOptions.fallbackOnCredentialErrors`: whether a model chain moves on to the next
   * entry after a 401, 403 or 402. Default: true.
   */
  fallbackOnCredentialErrors?: boolean
  /** MCP servers whose tools are registered in the ToolRegistry (see `adonis-ai-kit/mcp`). Denied until permitted. */
  mcp?: McpConfig
  /** Human approval of `ask` tools (see `adonis-ai-kit/approvals`). Default mode: `blocking`. */
  approvals?: {
    /** Default for calls that do not set `approvals`. Default: `blocking`. */
    mode?: ApprovalMode
    /**
     * Signs approval requests (HMAC, AI SDK `experimental_toolApprovalSecret`). At least 32 bytes. Wrap it with
     * `approvalSecret()` so that a logged config does not show it. Required for `resumable`.
     */
    secret?: string | Uint8Array | ApprovalSecret
    /** How long a pending approval waits for a decision, in ms. Default: 24 hours. */
    ttlMs?: number
    /** Allows `resumable` with a store that is not durable (tests and development). Default: false. */
    allowVolatileStore?: boolean
    /** The clock for expiry. Default: the current time. */
    now?: () => Date
  }
  /**
   * Optional `@adonisjs/transmit` wiring for `AiProvider` (`adonisTransmitObserver`). Also settable with the
   * provider constructor option (`new AiProvider(app, { transmit })`); the constructor option wins.
   * `true` enables the observer on the default `'ai'` channel. Requires the optional `@adonisjs/transmit` peer.
   */
  transmit?: boolean | AiTransmitConfig
}

/**
 * Serialization alias (`@adonisjs/lucid` `@Column({ serializeAs })`, `ApprovalSecret`, ...). `null` hides a field.
 * Secrets are never serialized in clear; see `serializeAs` / `redactSecret` / `ApprovalSecret`.
 */
export type SerializeAs = string | null

/** `AiConfig.conversations`. */
export interface ConversationsConfig {
  /** `ConversationStore`, `'memory'`, or `'lucid'`. */
  store?: ConversationStore | 'memory' | 'lucid'
  /** Request a durable store; with `@adonisjs/lucid`, auto-wires `LucidConversationStore`. */
  durable?: boolean
  /** Lucid connection name for an auto-wired `LucidConversationStore`. */
  connection?: string
  /** Conversations table for an auto-wired `LucidConversationStore`. Default `'ai_conversations'`. */
  conversationsTable?: string
  /** Messages table for an auto-wired `LucidConversationStore`. Default `'ai_conversation_messages'`. */
  messagesTable?: string
}

/** Options shared by calls that can run over a dynamic model chain. */
export interface ModelChainCallOptions {
  /**
   * Ordered chain of models (resolved models or references). When non-empty, the provider cascade
   * is not used: each entry is tried in order with its own per-credential circuit breaker.
   */
  models?: Array<ResolvedModel | string>
  /**
   * Whether a failure of the entry's credential (401, 403, 402) moves on to the next entry of `models`, which may
   * carry another key. Default: `AiConfig.fallbackOnCredentialErrors`, then true. A 401 on the last entry, or after
   * a tool ran, is thrown either way, and so is one from an ACP agent. The provider cascade is not affected.
   */
  fallbackOnCredentialErrors?: boolean
  /**
   * Called when a model failed with a retryable error, or with a credential error (401, 403, 402) while
   * `fallbackOnCredentialErrors` is on, or could not be attempted (missing provider package, config error, open
   * breaker), and the next entry is about to be tried.
   */
  onFallback?: (event: FallbackEvent) => unknown
}

export interface AiDriver {
  readonly name: string
  readonly defaultModel: string
  getModel(modelName?: string): LanguageModel | Promise<LanguageModel>
  ping?(): Promise<{ ok: boolean; latencyMs: number; error?: string }>
  /** Releases resources held by the driver (e.g. child processes). */
  shutdown?(): Promise<void> | void
}

export type ChatRole = 'system' | 'user' | 'assistant' | 'tool'

/** Chat messages use the AI SDK's `ModelMessage` shape. */
export type ChatMessage = ModelMessage

/**
 * Token usage normalized from AI SDK v7 (`inputTokens` / `outputTokens` / `*TokenDetails`).
 * `inputTokens` includes cached tokens; `outputTokens` includes reasoning tokens.
 */
export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  totalTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  reasoningTokens: number
  /** @deprecated Alias of `inputTokens` (AI SDK v4 name). */
  promptTokens: number
  /** @deprecated Alias of `outputTokens` (AI SDK v4 name). */
  completionTokens: number
}

export interface ToolGuardOptions {
  guard?: ActionGuard
  confirmation?: ConfirmationService
  sessionId?: string
  /** Confirmation timeout for `ask` tools, in ms. */
  timeoutMs?: number
}

/** Provider-specific call options keyed by provider name, e.g. `{ anthropic: { ... } }`. */
export type ProviderOptions = Record<string, Record<string, unknown>>

/** Cache lifetime of an Anthropic prompt-cache breakpoint. */
export type CacheTtl = '5m' | '1h'

/** Anthropic prompt-cache markers. Each key adds one breakpoint; at most four are sent. */
export interface PromptCacheOptions {
  /** Marks the system prompt (`instructions`). */
  instructions?: CacheTtl
  /** Marks the last tool, with the tools sorted by name so the cached prefix stays stable. */
  tools?: CacheTtl
}

export interface GenerateTextOptions<T = unknown> extends ModelChainCallOptions {
  prompt?: string
  messages?: ModelMessage[]
  system?: string
  provider?: string
  model?: string
  temperature?: number
  /** Maximum number of tokens to generate (AI SDK v7 `maxOutputTokens`). */
  maxOutputTokens?: number
  /** @deprecated Use `maxOutputTokens`. */
  maxTokens?: number
  topP?: number
  tools?: ToolSet
  /**
   * Per-tool permissions applied by the manager. `deny` tools are dropped, `ask` tools need a
   * human confirmation, tools not listed are `allow`.
   */
  toolPermissions?: Record<string, ToolPermission>
  /** Maximum number of model steps in a tool loop (mapped to `stopWhen: stepCountIs(n)`). */
  maxSteps?: number
  /** Custom stop condition(s) for the tool loop. Takes precedence over `maxSteps`. */
  stopWhen?: StopCondition<ToolSet> | StopCondition<ToolSet>[]
  /** Structured output schema; the parsed value is exposed as `output`. Works together with `tools`. */
  schema?: z.ZodType<T>
  /** Provider call retries performed by the AI SDK (SDK default applies when omitted). */
  maxRetries?: number
  /** Called after every model step. Callback errors are logged and ignored. */
  onStepFinish?: (step: StepResult<ToolSet>) => void | Promise<void>
  agentName?: string
  abortSignal?: AbortSignal
  metadata?: Record<string, unknown>
  toolGuard?: ToolGuardOptions
  /**
   * Runs before each step of the tool loop (AI SDK `prepareStep`). Its `model` is ignored with a warning:
   * fallback, the circuit breaker and cost stay bound to the attempt's model. Tools cannot be added here,
   * only narrowed with `activeTools`.
   */
  prepareStep?: PrepareStepFunction<ToolSet>
  /** Only these tools are offered to the model, in every step. Denied tools stay denied. */
  activeTools?: string[]
  /** Provider-specific call options (AI SDK `providerOptions`). Passed through as is. */
  providerOptions?: ProviderOptions
  /** Anthropic prompt-cache breakpoints for the system prompt and the tools. */
  promptCache?: PromptCacheOptions
  /** Repairs a tool call that names an unknown tool or has invalid input (AI SDK `repairToolCall`). */
  repairToolCall?: ToolCallRepairFunction<ToolSet>
  /**
   * Strips prose around the JSON answer before it is parsed with `schema` (see `extractFirstJsonValue`).
   * Off by default. Not applied to string models or ACP agents.
   */
  jsonRecovery?: boolean
  /**
   * Continues a stored conversation: the history is sent before this call's messages, and the turn is stored
   * after the model answered. The owner is checked on every call.
   */
  conversation?: ConversationCallOptions
  /**
   * `resumable`: an `ask` tool stops the run instead of waiting in memory. The result has `status: 'awaiting-approval'`
   * and `pendingApprovals`; `ai.conversations.resolveApprovals()` continues it. Needs `conversation` and
   * `approvals.secret`. Default: the config's `approvals.mode`, else `blocking`.
   */
  approvals?: ApprovalMode
  /**
   * Receives this call's lifecycle events (`call:started`, `attempt:started`, `step:finished`, `fallback`, then one
   * `call:completed` or `call:failed`). A throw or a rejected promise is logged and does not fail the call.
   */
  onEvent?: (event: AiEvent) => void | Promise<void>
  /** AI SDK telemetry settings (`telemetry`), passed through as is. */
  telemetry?: TelemetryOptions
  /**
   * Checks the call against a `BudgetEnforcer` before the model is called (`BudgetExceededError` when nothing is
   * left), stops the tool loop when the budget runs out, and charges the call's tokens and cost to it.
   */
  budget?: CallBudget
}

export interface GenerateTextResult<T = unknown> {
  text: string
  usage: TokenUsage
  costUsd?: number
  finishReason: string
  provider: string
  model: string
  toolCalls?: unknown[]
  toolResults?: unknown[]
  steps?: unknown[]
  /** Parsed structured output, present when `schema` was given. */
  output?: T
  /** Provider response metadata (`result.response` of the AI SDK). */
  rawResponse?: unknown
  /** The messages the model produced in this call (assistant and tool messages). */
  responseMessages: ModelMessage[]
  /** Set when the call continued a conversation: its id and the version after this turn was stored. */
  conversation?: { id: string; version: number }
  /** `awaiting-approval` when the run stopped at an `ask` tool (`approvals: 'resumable'`); resolve with `ai.conversations`. */
  status: 'completed' | 'awaiting-approval'
  /** The approvals the run is waiting for. Empty unless `status` is `awaiting-approval`. */
  pendingApprovals: PendingApproval[]
  /** Approvals that were denied because they expired before the decision (see `ai.conversations.resolveApprovals`). */
  expiredApprovalIds: string[]
  durationMs: number
}

export interface StreamTextOptions<T = unknown> extends GenerateTextOptions<T> {
  /** Called for every text delta once the stream is consumed. */
  onChunk?: (chunk: string) => void
  onFinish?: (result: { text: string; usage: TokenUsage; costUsd?: number }) => void
}

export type AiStreamPart = TextStreamPart<ToolSet>

export interface StreamTextResult<T = unknown> {
  textStream: AsyncIterable<string>
  fullStream: AsyncIterable<AiStreamPart>
  provider: string
  model: string
  /** Resolves when the stream ends, is aborted, or fails (never rejects, never hangs forever). */
  usage: Promise<TokenUsage>
  /**
   * Parsed structured output. Resolves to `undefined` when no `schema` was given; may reject when the
   * stream fails or is aborted, or when the output does not match the schema. With `schema`, the stream
   * is consumed to completion in the background so this settles even if nothing else reads the stream.
   */
  output: Promise<T | undefined>
  toTextStreamResponse(headers?: Record<string, string>): Response
  /** AI SDK UI message stream (compatible with `useChat`). */
  toUIMessageStreamResponse(
    options?: Parameters<AiStreamTextResult<ToolSet, any, any>['toUIMessageStreamResponse']>[0]
  ): Response
  /** @deprecated `toDataStreamResponse` was removed in AI SDK v5; alias of `toUIMessageStreamResponse`. */
  toDataStreamResponse(headers?: Record<string, string>): Response
  consume(): Promise<GenerateTextResult<T>>
  /** Cancels the underlying generation (e.g. when the HTTP client disconnected). */
  abort(reason?: unknown): void
  rawStream: AiStreamTextResult<ToolSet, any, any>
}

export interface GenerateObjectOptions<T> extends ModelChainCallOptions {
  prompt?: string
  messages?: ModelMessage[]
  system?: string
  provider?: string
  model?: string
  schema: z.ZodType<T>
  schemaName?: string
  schemaDescription?: string
  agentName?: string
  temperature?: number
  maxOutputTokens?: number
  /** @deprecated Use `maxOutputTokens`. */
  maxTokens?: number
  abortSignal?: AbortSignal
  /** Strips prose around the JSON answer before parsing (see `extractFirstJsonValue`). Off by default. */
  jsonRecovery?: boolean
  /** Receives this call's lifecycle events; see `GenerateTextOptions.onEvent`. */
  onEvent?: (event: AiEvent) => void | Promise<void>
  /** AI SDK telemetry settings (`telemetry`), passed through as is. */
  telemetry?: TelemetryOptions
  /** Checks and charges the call against a `BudgetEnforcer`; see `GenerateTextOptions.budget`. */
  budget?: CallBudget
}

export interface GenerateObjectResult<T> {
  object: T
  usage: TokenUsage
  costUsd?: number
  provider: string
  model: string
  durationMs: number
}

/** Default call options bound onto a scoped manager via `ai.withDefaults(...)`. */
export interface AiDefaults {
  models?: Array<ResolvedModel | string>
  provider?: string
  model?: string
  agentName?: string
  temperature?: number
  maxOutputTokens?: number
  tools?: ToolSet
  toolPermissions?: Record<string, ToolPermission>
  toolGuard?: ToolGuardOptions
  maxSteps?: number
  stopWhen?: StopCondition<ToolSet> | StopCondition<ToolSet>[]
  budget?: CallBudget
  /**
   * Default conversation for calls in this scope. `owner` may be set alone (for example `{ owner: 'user:42' }`);
   * the call supplies `id`. A call's own `conversation` fields win, and its `id` is kept.
   */
  conversation?: Partial<ConversationCallOptions>
  approvals?: ApprovalMode
  jsonRecovery?: boolean
  promptCache?: PromptCacheOptions
  fallbackOnCredentialErrors?: boolean
  onEvent?: (event: AiEvent) => void | Promise<void>
  onFallback?: (event: FallbackEvent) => unknown
  abortSignal?: AbortSignal
  metadata?: Record<string, unknown>
  providerOptions?: ProviderOptions
  /**
   * Receives agent-pipeline `AiEvent`s (`ai:agent:*`, `ai:approval:*`, `ai:cost`, `ai:fallback_invoked`, …) for
   * every `AgentRunner` in this scope. Raw `ai:*` call events go to the `AiManager`-level `observer` and per-call
   * `onEvent`, not this scoped observer. Observer errors are swallowed.
   */
  observer?: AiObserver
}

export interface StreamAIOptions {
  /**
   * `sse`    - legacy `event: message` frames with JSON `{type:'chunk',text}` and a `[DONE]` sentinel
   * `events` - SSE frames for text deltas, tool calls, tool results, finish metadata and errors (`fullStream`)
   * `ui`     - AI SDK UI message stream (use with `useChat`)
   * `text`   - raw text chunks
   */
  mode?: 'sse' | 'events' | 'ui' | 'text'
  event?: string
  onChunk?: (chunk: string) => void
  onFinish?: (fullText: string) => void
  onError?: (error: Error) => void
  headers?: Record<string, string>
  /** Interval of SSE keep-alive comments in ms. 0 disables. Default: 15000 */
  heartbeatMs?: number
  /** Include `error.message` in SSE error events. Default: false (generic message). */
  exposeErrors?: boolean
}
