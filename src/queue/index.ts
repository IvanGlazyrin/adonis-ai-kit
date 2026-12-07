/**
 * Optional `@adonisjs/queue` integration (`@adonisjs/queue` `Job`, `JobOptions`, `Job.dispatch`, `Job.schedule`,
 * `ScheduleBuilder`, `Locator`, `jobFactory`, `'queue.manager'`, `@adonisjs/queue/services/main`, `FakeAdapter`,
 * `fake`, `QueueManager.fake`, `make:job`, `queue:work`, `queue:scheduler:*`, `queue-scheduler-*`, `queue:migrate`;
 * **no separate scheduler-run command**). `@adonisjs/queue` is an optional peer; every `@adonisjs/queue` reference is lazy.
 *
 * `RunAgentJob`, `ResumeApprovalsJob`, `RegisterAiJobs`, `classifyAgentJobError`, `shouldRetryAgentJob`,
 * `createQueueFakeAdapter`, `withQueueFake`. No app queue provider registration inside this kit; app registers
 * `@adonisjs/queue` provider + `@adonisjs/queue/commands`. `approvals.mode='resumable'` needs `approvals.secret`,
 * durable `ConversationStore` (`ConversationStore.durable === true`, e.g. `LucidConversationStore`) or
 * `approvals.allowVolatileStore`, `conversation.owner`, `ConversationConflictError`. `app.container.make('ai')`.
 */
export { RunAgentJob, classifyAgentJobError, shouldRetryAgentJob, runAgentJobWithAi } from './run_agent_job.js'
export type { RunAgentJobPayload } from './run_agent_job.js'

export { ResumeApprovalsJob, resumeApprovalsWithAi, ConversationConflictError } from './resume_approvals_job.js'
export type {
  ResumeApprovalsJobPayload,
  ResumeApprovalsCallOptions,
  QueueSafeResumeCallOptions,
} from './resume_approvals_job.js'

export { RegisterAiJobs, RUN_AGENT_JOB_NAME, RESUME_APPROVALS_JOB_NAME, QUEUE_PACKAGE } from './register.js'
export type { RegisterAiJobsOptions, RegisterAiJobsApp } from './register.js'

export { createQueueFakeAdapter, withQueueFake } from './fake.js'
export type { QueueFakeAdapter, QueueFakeAdapterType, QueueFakeJobRecord, WithQueueFakeFn } from './fake.js'

export type {
  QueueJob,
  QueueJobClass,
  QueueJobContext,
  QueueJobDispatcher,
  QueueJobOptions,
  QueueLocator,
  QueueModule,
  QueueScheduleBuilder,
} from './queue_job.js'

export type { ResumeCallOptions } from '../conversations/conversations.js'
export type { ApprovalDecision, ApprovalMode, PendingApproval, StoredApproval } from '../approvals/types.js'
export type { ApprovalState } from '../approvals/types.js'
export type { ApprovalRun } from '../approvals/resumable.js'
export type { ApprovalSecret } from '../approvals/secret.js'
export type { ConversationCallOptions, ConversationStore } from '../conversations/types.js'

// `approvalsFromMessages`, `approvalStateOf`, `approvals`, `approvals.secret`, `approvals.mode`,
// `approvals.allowVolatileStore`, `approvalSecret`, `ScopedAiManager`, `ScopedAiManager.withDefaults`, `AiManager`,
// `AgentRunner`, `ToolRegistry`, `ActionGuard`, `CostTracker`, `ConversationStore`, `MemoryConversationStore`,
// `LucidConversationStore`, `ConversationConflictError`, `ConfirmationService`, `Conversations`, `PendingApproval`,
// `ApprovalDecision`, `StoredApproval`, `ApprovalRun`, `ApprovalState`, `approvalsFromMessages`, `approvalStateOf`,
// `ConversationCallOptions`, `conversation.owner`, `classifyError`, `isRetryableError`, `provider/model` precedence preserved.
