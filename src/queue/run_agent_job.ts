import type { ModelMessage } from 'ai'
import type {
  Job as AdonisQueueJob,
  JobDispatcher as AdonisQueueJobDispatcher,
  ScheduleBuilder as AdonisQueueScheduleBuilder,
} from '@adonisjs/queue'
import type { JobOptions as AdonisQueueJobOptions } from '@adonisjs/queue/types'
import type { ApprovalMode } from '../approvals/types.js'
import type { ConversationCallOptions } from '../conversations/types.js'
import type { ConversationStore } from '../conversations/types.js'
import type { ResolvedModel } from '../models/index.js'
import { containerMake } from '../adonis/index.js'
import { classifyError, isRetryableError, type ErrorClassification } from '../error_classifier.js'
import type { GenerateTextOptions, GenerateTextResult } from '../types.js'
import {
  QueueJobBase,
  invalidArgument,
  type QueueJobOptions,
  type QueueJobContext,
  type QueueScheduleBuilder,
  type QueueJobDispatcher,
} from './queue_job.js'
import { loadAdonisApp } from './app.js'

/** Payload accepted by `RunAgentJob`. Everything except `prompt` is optional. */
export interface RunAgentJobPayload {
  /** Prompt for the model. Required. */
  prompt: string
  /** Agent / cost attribution name. */
  agentName?: string
  /** Explicit provider override; never re-overridden. */
  provider?: string
  /** Explicit model override; never re-overridden. */
  model?: string
  /** Explicit model chain; never re-overridden. Functions / in-memory-only fields cannot cross a remote queue. */
  models?: Array<ResolvedModel | string>
  /**
   * Continue a stored conversation. `conversation.owner` is required by `Conversations`.
   * Queue payloads are JSON-serialized; `ConversationCallOptions.prepareHistory` is intentionally not accepted here.
   * Use in-process `AiManager.generateText` when a `prepareHistory` function is needed.
   */
  conversation?: Omit<ConversationCallOptions, 'prepareHistory'>
  /** `approvals: 'blocking' | 'resumable'`; `approvals.mode` config supplies the default. */
  approvals?: ApprovalMode
  /** Maximum number of model steps in a tool loop. */
  maxSteps?: number
  /** Call metadata forwarded to the kit. */
  metadata?: Record<string, unknown>
  /** Extra system prompt (for a named agent, appended; for a plain call, `system`). */
  system?: string
  /** Sampling temperature. */
  temperature?: number
  /** Maximum number of output tokens (AI SDK v7 `maxOutputTokens`). */
  maxOutputTokens?: number
}

/** Fields copied from the payload only when explicitly provided; nothing is re-overridden. */
const RUN_AGENT_CALL_KEYS = [
  'agentName',
  'provider',
  'model',
  'models',
  'conversation',
  'approvals',
  'maxSteps',
  'metadata',
  'system',
  'temperature',
  'maxOutputTokens',
] as const satisfies ReadonlyArray<keyof RunAgentJobPayload>

/** Classify an agent job error with the kit `classifyError`; no provider credentials or payload are read. */
export function classifyAgentJobError(error: unknown, abortSignal?: AbortSignal): ErrorClassification {
  return classifyError(error, abortSignal)
}

/**
 * Advisory error classification. `retryable` + `isRetryableError`; fatal validation, config, approval,
 * `ConversationConflictError`, aborted work and unknown errors are not marked retryable here.
 *
 * Verified `@adonisjs/queue@0.7` has **no per-error retry hook**. When `JobOptions.maxRetries` is `N`, *every*
 * error thrown by `execute()` is retried, up to `N` retries after the first failed execution (`1 + N` total attempts);
 * fatal vs retryable classification does not filter which errors `@adonisjs/queue` retries. Nothing is silently swallowed.
 * Use this helper only to choose app-owned retry/re-dispatch / `failed()` policy; `@adonisjs/queue` itself does not call it.
 */
export function shouldRetryAgentJob(error: unknown, abortSignal?: AbortSignal): boolean {
  const classification = classifyAgentJobError(error, abortSignal)
  return classification.kind === 'retryable' && isRetryableError(classification.errorClass)
}

/** `@adonisjs/queue` `Job` that runs one `AiManager`/`ScopedAiManager` call in a queue worker. */
class RunAgentJobImpl extends QueueJobBase {
  /** `@adonisjs/queue` `JobOptions`. Additive defaults only; no app/queue provider registration. */
  static options: QueueJobOptions = {}

  declare payload: RunAgentJobPayload
  declare context: QueueJobContext

  readonly #injectedAppOrContainer?: unknown

  /** AdonisJS `jobFactory` uses `app.container.make(JobClass)`; an app/container may also be injected directly. */
  constructor(...args: unknown[]) {
    super()
    this.#injectedAppOrContainer = args[0]
  }

  async execute(): Promise<void> {
    const payload = this.payload
    if (!payload || typeof payload !== 'object') throw invalidArgument('RunAgentJob payload must be an object')
    if (typeof payload.prompt !== 'string') throw invalidArgument('RunAgentJob payload.prompt must be a string')
    if (payload.prompt.trim() === '') throw invalidArgument('RunAgentJob payload.prompt must not be empty')

    const appOrContainer = this.#injectedAppOrContainer ?? (await loadAdonisApp())
    const ai = await containerMake<unknown>(appOrContainer, 'ai')
    // The worker's abort signal (timeout / graceful shutdown) aborts in-flight model work.
    await runAgentJobWithAi(ai, payload, this.signal)
  }

  /**
   * `@adonisjs/queue` permanent-failure hook. Retry/failure policy stays with `@adonisjs/queue`;
   * `classifyAgentJobError` is exported for apps that want to act on the classification themselves
   * (it is advisory). Computing it here would only discard the result, and logging the raw error risks secrets.
   */
  async failed(_error: Error): Promise<void> {}
}

// Keep runtime constructor name equal to Locator/FakeAdapter registration name even though the class is module-local.
Object.defineProperty(RunAgentJobImpl, 'name', { value: 'RunAgentJob' })

/** `@adonisjs/queue` `Job<RunAgentJobPayload>`. */
export interface RunAgentJob extends AdonisQueueJob<RunAgentJobPayload> {}

/** `@adonisjs/queue` `JobClass` constructor + inherited `Job.dispatch` / `Job.schedule`. */
export interface RunAgentJobConstructor {
  new (...args: any[]): RunAgentJob
  name: string
  options?: AdonisQueueJobOptions
  dispatch(payload: RunAgentJobPayload): AdonisQueueJobDispatcher<RunAgentJobPayload>
  dispatchMany(payloads: RunAgentJobPayload[]): unknown
  schedule(payload: RunAgentJobPayload): AdonisQueueScheduleBuilder<RunAgentJobPayload>
}

/** `@adonisjs/queue` `Job` subclass, prototype-patched to real `Job` when installed; no top-level `@adonisjs/queue`. */
export const RunAgentJob = RunAgentJobImpl as unknown as RunAgentJobConstructor

/** Run one `RunAgentJob` payload against an `AiManager` / `ScopedAiManager`. */
export async function runAgentJobWithAi(
  aiRoot: unknown,
  payload: RunAgentJobPayload,
  abortSignal?: AbortSignal
): Promise<GenerateTextResult> {
  const scoped = scopedAi(aiRoot)
  const callOptions = callOptionsOf(payload)
  if (abortSignal && callOptions.abortSignal === undefined) callOptions.abortSignal = abortSignal
  const result = await (scoped as { generateText(options: GenerateTextOptions): Promise<GenerateTextResult> }).generateText(
    callOptions
  )
  return result
}

/** `ScopedAiManager.withDefaults` with NO injected provider/model/models; call-level explicit overrides win. */
function scopedAi(aiRoot: unknown): unknown {
  if (aiRoot && typeof (aiRoot as { withDefaults?: unknown }).withDefaults === 'function') {
    return (aiRoot as { withDefaults(defaults: Record<string, never>): unknown }).withDefaults({})
  }
  return aiRoot
}

/** Build `GenerateTextOptions`, copying only keys that are present. No provider/model/models fallbacks are inserted. */
function callOptionsOf(payload: RunAgentJobPayload): GenerateTextOptions {
  const callOptions: GenerateTextOptions = { prompt: payload.prompt }
  const source = payload as unknown as Record<string, unknown>
  const target = callOptions as Record<string, unknown>
  for (const key of RUN_AGENT_CALL_KEYS) {
    if (payload[key] !== undefined) target[key] = source[key]
  }
  return callOptions
}

/** `@adonisjs/queue` re-exports `Job`; `RunAgentJob.dispatch` / `schedule` are inherited `Job` helpers. */
export type RunAgentJobDispatcher = QueueJobDispatcher<RunAgentJobPayload>
export type RunAgentScheduleBuilder = QueueScheduleBuilder<RunAgentJobPayload>
export type RunAgentConversation = Omit<ConversationCallOptions, 'prepareHistory'>
export type RunAgentMessage = ModelMessage
export type RunAgentConversationStore = ConversationStore
