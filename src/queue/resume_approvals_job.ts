import type {
  Job as AdonisQueueJob,
  JobDispatcher as AdonisQueueJobDispatcher,
  ScheduleBuilder as AdonisQueueScheduleBuilder,
} from '@adonisjs/queue'
import type { JobOptions as AdonisQueueJobOptions } from '@adonisjs/queue/types'
import { APPROVAL_SECRET_MIN_BYTES, ApprovalSecret } from '../approvals/secret.js'
import type { ApprovalDecision, ApprovalMode } from '../approvals/types.js'
import { ConversationConflictError } from '../conversations/errors.js'
import type { ConversationStore } from '../conversations/types.js'
import type { ResumeCallOptions } from '../conversations/conversations.js'
import { containerMake } from '../adonis/index.js'
import { AiException } from '../errors.js'
import type { GenerateTextResult } from '../types.js'
import { QueueJobBase, invalidArgument, type QueueJobContext, type QueueJobOptions } from './queue_job.js'

/**
 * JSON-serializable subset of kit `ResumeCallOptions`. Functions, Zod schemas, tools, `prepareStep`, `repairToolCall`,
 * `onEvent`, `onStepFinish`, `onFallback`, `abortSignal`, `stopWhen`, `budget`, `telemetry`, `prompt`, `messages`,
 * `conversation`, and `approvals` cannot cross `@adonisjs/queue`. `metadata`, `providerOptions`, `models`, etc. must
 * contain only queue-serializable values. Kit `ResumeCallOptions` itself remains available in-process.
 */
const QUEUE_SAFE_RESUME_CALL_OPTION_KEYS = [
  'provider',
  'model',
  'models',
  'system',
  'temperature',
  'maxOutputTokens',
  'maxTokens',
  'topP',
  'maxSteps',
  'maxRetries',
  'agentName',
  'metadata',
  'toolPermissions',
  'activeTools',
  'providerOptions',
  'promptCache',
  'jsonRecovery',
  'fallbackOnCredentialErrors',
] as const satisfies readonly (keyof ResumeCallOptions)[]

/** Queue-safe `ResumeCallOptions`. A serializable subset; no function-valued `ResumeCallOptions`. */
export type QueueSafeResumeCallOptions = Pick<ResumeCallOptions, (typeof QUEUE_SAFE_RESUME_CALL_OPTION_KEYS)[number]>

const QUEUE_SAFE_RESUME_CALL_OPTION_KEY_SET = new Set<string>(QUEUE_SAFE_RESUME_CALL_OPTION_KEYS)

/** `Conversations.resolveApprovals` / `Conversations.resume` `ResumeCallOptions`, inlined or nested; queue-safe. */
export type ResumeApprovalsCallOptions = QueueSafeResumeCallOptions

/**
 * Payload for resuming a paused `approvals: 'resumable'` conversation in a durable `ConversationStore`.
 *
 * `id` / `conversationId`, `owner`, `ApprovalDecision[]`, `ResumeCallOptions`, `resume`.
 * `callOptions` (or `options`) nested `ResumeCallOptions` are merged after inline fields; nested `callOptions` wins.
 * Use `QueueSafeResumeCallOptions`, a JSON-serializable subset of kit `ResumeCallOptions`.
 */
export type ResumeApprovalsJobPayload = QueueSafeResumeCallOptions & {
  /** Conversation id. `conversationId` is an alias. One of `id` / `conversationId` is required. */
  id?: string
  /** Conversation id alias. */
  conversationId?: string
  /** Conversation owner (`ConversationCallOptions.owner`, checked on every call). */
  owner: string
  /** A decision for every pending approval; required unless `resume` continues already-decided approvals. */
  decisions?: ApprovalDecision[]
  /** Alias of `decisions`. */
  approvals?: ApprovalDecision[]
  /** Alias of `decisions`. */
  approvalDecisions?: ApprovalDecision[]
  /** `ResumeCallOptions` forwarded to `Conversations`. Nested `callOptions` wins over inline fields. Queue-safe. */
  callOptions?: QueueSafeResumeCallOptions
  /** `ResumeCallOptions` alias. `callOptions` wins when both are set. Queue-safe. */
  options?: QueueSafeResumeCallOptions
  /**
   * `true`: call `Conversations.resume` for already-decided approvals; `resume` requires no `decisions`.
   * `false` / omitted: call `Conversations.resolveApprovals` with `decisions`.
   */
  resume?: boolean
}

/** `@adonisjs/queue` `Job` that resumes durable `approvals: 'resumable'` conversations after `ConversationConflictError`-safe retries. */
class ResumeApprovalsJobImpl extends QueueJobBase {
  /** `@adonisjs/queue` `JobOptions`. */
  static options: QueueJobOptions = {}

  declare payload: ResumeApprovalsJobPayload
  declare context: QueueJobContext

  readonly #injectedAppOrContainer?: unknown

  /** AdonisJS `jobFactory` uses `app.container.make(JobClass)`; app/container injection is also accepted. */
  constructor(...args: unknown[]) {
    super()
    this.#injectedAppOrContainer = args[0]
  }

  async execute(): Promise<void> {
    const payload = this.payload
    if (!payload || typeof payload !== 'object') throw invalidArgument('ResumeApprovalsJob payload must be an object')

    const appOrContainer = this.#injectedAppOrContainer ?? (await loadAdonisApp())
    const ai = await containerMake<unknown>(appOrContainer, 'ai')
    await resumeApprovalsWithAi(ai, payload)
  }

  /** `@adonisjs/queue` permanent-failure hook. `ConversationConflictError` itself is not swallowed. */
  async failed(_error: Error): Promise<void> {}
}

Object.defineProperty(ResumeApprovalsJobImpl, 'name', { value: 'ResumeApprovalsJob' })

/** `@adonisjs/queue` `Job<ResumeApprovalsJobPayload>`. */
export interface ResumeApprovalsJob extends AdonisQueueJob<ResumeApprovalsJobPayload> {}

/** `@adonisjs/queue` `JobClass` constructor + inherited `Job.dispatch` / `Job.schedule`. */
export interface ResumeApprovalsJobConstructor {
  new (...args: any[]): ResumeApprovalsJob
  name: string
  options?: AdonisQueueJobOptions
  dispatch(payload: ResumeApprovalsJobPayload): AdonisQueueJobDispatcher<ResumeApprovalsJobPayload>
  dispatchMany(payloads: ResumeApprovalsJobPayload[]): unknown
  schedule(payload: ResumeApprovalsJobPayload): AdonisQueueScheduleBuilder<ResumeApprovalsJobPayload>
}

/** `@adonisjs/queue` `Job` subclass; prototype-patched to real `Job` when installed; no top-level `@adonisjs/queue`. */
export const ResumeApprovalsJob = ResumeApprovalsJobImpl as unknown as ResumeApprovalsJobConstructor

/** Validate `approvals.mode='resumable'` + durable `ConversationStore` + `approvals.secret`, then resume. */
export async function resumeApprovalsWithAi(aiRoot: unknown, payload: ResumeApprovalsJobPayload): Promise<GenerateTextResult> {
  if (!aiRoot || typeof aiRoot !== 'object') throw invalidArgument('ResumeApprovalsJob needs an AiManager bound as "ai"')

  const id = conversationIdOf(payload)
  const owner = payload.owner
  if (typeof owner !== 'string' || owner.trim() === '') throw invalidArgument('ResumeApprovalsJob payload.owner must be a non-empty string')

  const ai = aiRoot as {
    getConfig?: () => { approvals?: { mode?: ApprovalMode; secret?: unknown; allowVolatileStore?: boolean } }
    conversations?: ConversationsLike
  }
  const config = typeof ai.getConfig === 'function' ? ai.getConfig() : {}
  const approvalsConfig = config.approvals ?? {}

  if (approvalsConfig.mode !== 'resumable') {
    throw new AiException('ResumeApprovalsJob requires approvals.mode=\'resumable\'', 'E_AI_CONFIG_ERROR')
  }
  if (!hasApprovalSecret(approvalsConfig.secret)) {
    throw new AiException('ResumeApprovalsJob requires approvals.secret (at least 32 bytes)', 'E_AI_CONFIG_ERROR')
  }

  const conversations = ai.conversations
  if (!conversations || typeof conversations.resolveApprovals !== 'function' || typeof conversations.resume !== 'function') {
    throw new AiException('ResumeApprovalsJob requires AiManager.conversations', 'E_AI_CONFIG_ERROR')
  }

  const conversationStore: ConversationStore | undefined = conversations.store
  const durable = conversationStore?.durable === true
  if (!durable && approvalsConfig.allowVolatileStore !== true) {
    throw new AiException(
      'ResumeApprovalsJob requires a durable ConversationStore (ConversationStore.durable === true); approvals.allowVolatileStore is for tests and development only.',
      'E_AI_CONFIG_ERROR'
    )
  }

  const callOptions = resumeCallOptionsOf(payload)
  if (payload.resume === true) {
    return conversations.resume(id, owner, callOptions)
  }

  const decisions = decisionsOf(payload)
  if (decisions === undefined) throw invalidArgument('ResumeApprovalsJob payload.decisions (ApprovalDecision[]) is required')
  return conversations.resolveApprovals(id, owner, decisions, callOptions)
}

/** Kit `ConversationConflictError` is re-exported for queue-worker `failed()` hooks; never converted to a retry classification. */
export { ConversationConflictError }

interface ConversationsLike {
  store?: ConversationStore
  resolveApprovals(id: string, owner: string, decisions: ApprovalDecision[], callOptions?: ResumeCallOptions): Promise<GenerateTextResult>
  resume(id: string, owner: string, callOptions?: ResumeCallOptions): Promise<GenerateTextResult>
}

function conversationIdOf(payload: ResumeApprovalsJobPayload): string {
  const id = payload.id ?? payload.conversationId
  if (typeof id !== 'string' || id.trim() === '') {
    throw invalidArgument('ResumeApprovalsJob payload.id / payload.conversationId is required')
  }
  return id
}

function decisionsOf(payload: ResumeApprovalsJobPayload): ApprovalDecision[] | undefined {
  if (payload.decisions !== undefined) return validateDecisions(payload.decisions)
  if (payload.approvals !== undefined) return validateDecisions(payload.approvals)
  if (payload.approvalDecisions !== undefined) return validateDecisions(payload.approvalDecisions)
  return undefined
}

function validateDecisions(decisions: unknown): ApprovalDecision[] {
  if (!Array.isArray(decisions)) throw invalidArgument('ResumeApprovalsJob payload.decisions must be ApprovalDecision[]')
  for (const decision of decisions) {
    if (
      !decision ||
      typeof decision !== 'object' ||
      typeof (decision as ApprovalDecision).approvalId !== 'string' ||
      typeof (decision as ApprovalDecision).approved !== 'boolean'
    ) {
      throw invalidArgument('Each decision needs an approvalId and approved: boolean')
    }
  }
  return decisions as ApprovalDecision[]
}

function resumeCallOptionsOf(payload: ResumeApprovalsJobPayload): ResumeCallOptions {
  const source = payload as Record<string, unknown>
  const callOptions = cleanResumeCallOptions(source)
  const optionsAlias = cleanResumeCallOptions(isRecord(source.options) ? source.options : {})
  const callOptionsAlias = cleanResumeCallOptions(isRecord(source.callOptions) ? source.callOptions : {})
  return { ...callOptions, ...optionsAlias, ...callOptionsAlias } as ResumeCallOptions
}

function cleanResumeCallOptions(value: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, fieldValue] of Object.entries(value)) {
    if (!QUEUE_SAFE_RESUME_CALL_OPTION_KEY_SET.has(key)) continue
    if (fieldValue !== undefined) out[key] = fieldValue
  }
  return out
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasApprovalSecret(secret: unknown): boolean {
  if (secret instanceof ApprovalSecret) return true
  if (secret === undefined || secret === null || secret === '') return false
  if (typeof secret === 'string') return Buffer.byteLength(secret, 'utf8') >= APPROVAL_SECRET_MIN_BYTES
  if (secret instanceof Uint8Array) return secret.byteLength >= APPROVAL_SECRET_MIN_BYTES
  // `@poppinss/utils` `Secret` / `release()` / `reveal()` are accepted by kit approval helpers.
  if (typeof secret === 'object') {
    const obj = secret as { release?: () => unknown; reveal?: () => unknown }
    if (typeof obj.release === 'function' || typeof obj.reveal === 'function') return true
  }
  return false
}

async function loadAdonisApp(): Promise<unknown> {
  const mod = (await import('@adonisjs/core/services/app')) as { default: unknown }
  return mod.default
}
