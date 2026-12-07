import type { ApplicationService } from '@adonisjs/core/types'
import { appMode } from '../adonis/index.js'
import { ResumeApprovalsJob } from './resume_approvals_job.js'
import { RunAgentJob } from './run_agent_job.js'
import {
  QUEUE_PACKAGE,
  importQueueModule,
  installRealQueueJobBase,
  type QueueLocator,
  type QueueModule,
  type QueueScheduleBuilder,
} from './queue_job.js'

/** `@adonisjs/queue` registered job name for `RunAgentJob`. */
export const RUN_AGENT_JOB_NAME = 'RunAgentJob'
/** `@adonisjs/queue` registered job name for `ResumeApprovalsJob`. */
export const RESUME_APPROVALS_JOB_NAME = 'ResumeApprovalsJob'

/** Re-export optional-queue type surface. */
export type { QueueJob, QueueJobOptions, QueueScheduleBuilder, QueueLocator, QueueJobClass } from './queue_job.js'
export type QueueSchedule = QueueScheduleBuilder

/** Injectable `RegisterAiJobs` seams. `@adonisjs/queue` itself is never a hard dependency. */
export interface RegisterAiJobsOptions {
  /** Injectable `@adonisjs/queue` `Locator`. When provided, package discovery is bypassed. */
  locator?: QueueLocator
  /** Injectable lazy `@adonisjs/queue` `import()`. Return `null` / `undefined`, or throw, for a no-op. */
  importQueue?: () => Promise<QueueModule | null | undefined> | QueueModule | null | undefined
  /** Injectable warmup check. Return `true` to skip. Default `app.getMode() === 'warmup'`. */
  checkMode?: (app: ApplicationService | undefined) => boolean | Promise<boolean>
}

/** Minimal app shape read by `RegisterAiJobs`. */
export interface RegisterAiJobsApp {
  getMode?: () => string
}

/**
 * Register kit AI jobs with `@adonisjs/queue` `Locator`.
 *
 * - `RegisterAiJobs(app?, options?)`.
 * - `app.getMode() === 'warmup'` -> skip (checked first; injectable `checkMode`).
 * - Optional `@adonisjs/queue` missing / `importQueue()` returning `null` / throwing -> no-op.
 * - `Locator.register('RunAgentJob', RunAgentJob)`.
 * - `Locator.register('ResumeApprovalsJob', ResumeApprovalsJob)`.
 * - Registered classes are instantiated by `@adonisjs/queue` `jobFactory`, normally `app.container.make(JobClass)`.
 *
 * **No app queue provider registration, no `@adonisjs/redis`, no app scheduler boot, no separate scheduler-run command.**
 */
export async function RegisterAiJobs(app?: ApplicationService, options: RegisterAiJobsOptions = {}): Promise<boolean> {
  const warmup = options.checkMode ? await options.checkMode(app) : checkWarmup(app)
  if (warmup) return false

  let locator: QueueLocator | undefined = options.locator
  if (!locator) {
    let queueModule: QueueModule | null | undefined
    try {
      queueModule = options.importQueue ? await options.importQueue() : await importQueueModule()
    } catch {
      // optional `@adonisjs/queue` missing / not loadable: no-op
      return false
    }
    if (!queueModule) return false
    locator = queueModule.Locator
    installRealQueueJobBase(queueModule.Job)
  }

  if (!locator || typeof locator.register !== 'function') return false

  locator.register(RUN_AGENT_JOB_NAME, RunAgentJob)
  locator.register(RESUME_APPROVALS_JOB_NAME, ResumeApprovalsJob)
  return true
}

function checkWarmup(app: ApplicationService | undefined): boolean {
  // Requirement: checks `app.getMode() === 'warmup'`. Fall back to the kit's fault-tolerant `appMode`.
  try {
    if (typeof app?.getMode === 'function') return app.getMode() === 'warmup'
  } catch {
    return false
  }
  return appMode(app) === 'warmup'
}

/** Optional `@adonisjs/queue` package name. */
export { QUEUE_PACKAGE }
